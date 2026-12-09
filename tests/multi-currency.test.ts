import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { convert, withSpread, type RateTable } from "@/lib/currency";
import { checkProviderRates, refreshRates } from "@/lib/fx";
import { clearSettingsCache, setSetting } from "@/lib/settings";
import { syncPayouts } from "@/lib/payouts";
import { payoutAmounts } from "@/lib/commission";
import { ensurePersonalOrg } from "@/lib/org";
import { makeOrder, makeProduct, makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
vi.mock("next/headers", () => ({ headers: () => new Headers() }));
vi.mock("@/lib/admin-guard", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireAdmin: async () => (caller?.role === "ADMIN" ? caller : null),
    forbidden: () => NextResponse.json({ error: "Forbidden" }, { status: 403 }),
  };
});
const sent: Array<{ subject: string }> = [];
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  opsAddress: () => "ops@test.local",
  sendMail: vi.fn(async (m: { subject: string }) => {
    sent.push(m);
    return { ok: true };
  }),
}));

const { POST: checkout } = await import("@/app/api/checkout/route");
const { GET: getSettings, PATCH: patchSettings } = await import("@/app/api/admin/settings/route");
const { POST: createRequest } = await import("@/app/api/requests/route");
const { PUT: putQuote } = await import("@/app/api/requests/[id]/quote/route");
const { POST: award } = await import("@/app/api/requests/[id]/award/route");

type U = Awaited<ReturnType<typeof makeUser>>;
const as = (u: U | null) => { caller = u && { id: u.id, role: u.role, email: u.email, name: u.name }; };
const json = (method: string, body?: unknown) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RATES = { USD: 0.75, EUR: 0.65, AED: 0.75 * 3.6725, TRY: 32 };
const ship = { name: "Buyer Co", address: "1 Steel Rd", city: "Hamilton", region: "ON", country: "CA" };

async function storeRates(rates: Partial<typeof RATES>, asOf = new Date()) {
  for (const [currency, rate] of Object.entries(rates)) {
    await prisma.fxRate.create({ data: { currency, rateMicros: Math.round(rate * 1_000_000), source: "test", asOf } });
  }
}

async function supplier(payoutCurrency = "CAD") {
  const u = await makeUser("SUPPLIER");
  await prisma.supplierProfile.create({ data: { userId: u.id, businessName: `${u.name} Supply`, approved: true } });
  const orgId = await ensurePersonalOrg(u.id);
  await prisma.organization.update({ where: { id: orgId }, data: { payoutCurrency, supplierApprovedAt: new Date(), isSupplier: true } });
  return { u, orgId };
}

async function cartWith(buyer: U, lines: Array<{ productId: string; quantity: number }>) {
  const cart = await prisma.cart.upsert({ where: { userId: buyer.id }, create: { userId: buyer.id }, update: {} });
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
  for (const l of lines) await prisma.cartItem.create({ data: { cartId: cart.id, ...l } });
}

async function listed(supplierId: string, priceCents: number, currency: string) {
  const p = await makeProduct(supplierId, { priceCents, stock: 50 });
  return prisma.product.update({ where: { id: p.id }, data: { currency } });
}

async function resetSettings() {
  await prisma.appSetting.deleteMany();
  clearSettingsCache();
}

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await storeRates(RATES);
});
beforeEach(async () => {
  await resetSettings();
  sent.length = 0;
});
afterEach(() => {
  delete process.env.COMMISSION_REQUEST_BPS;
});
afterAll(async () => {
  await resetSettings();
});

describe("conversion arithmetic", () => {
  it("goes through CAD, rounds once, and adds the spread only across currencies", () => {
    const r = { CAD: 1, ...RATES } as RateTable;
    expect(convert(10_000, "EUR", "CAD", r)).toBe(15_385);
    expect(convert(10_000, "EUR", "USD", r)).toBe(11_538);
    expect(withSpread(10_000, "EUR", "CAD", r, 100)).toBe(15_538);
    expect(withSpread(10_000, "CAD", "CAD", r, 100)).toBe(10_000);
  });

  it("rejects a day's rates when AED leaves its USD peg", () => {
    expect(checkProviderRates({ ...RATES }).ok).toBe(true);
    const off = checkProviderRates({ ...RATES, AED: RATES.USD * 3.8 });
    expect(off).toMatchObject({ ok: false });
    expect(checkProviderRates({ USD: 0.7 })).toMatchObject({ ok: false });
  });
});

describe("orders across currencies", () => {
  it("with only CAD enabled, converts a EUR line into a CAD order with the spread, and pays the EUR supplier in EUR", async () => {
    const [cad, eur, buyer] = await Promise.all([supplier("CAD"), supplier("EUR"), makeUser()]);
    const pCad = await listed(cad.u.id, 5_000, "CAD");
    const pEur = await listed(eur.u.id, 10_000, "EUR");
    await cartWith(buyer, [{ productId: pCad.id, quantity: 1 }, { productId: pEur.id, quantity: 2 }]);
    as(buyer);

    // A currency that is not enabled is refused.
    expect((await checkout(json("POST", { ...ship, currency: "USD" }))).status).toBe(400);

    const res = await checkout(json("POST", ship));
    expect(res.status).toBe(200);
    const { id } = await res.json();
    const order = await prisma.order.findUniqueOrThrow({ where: { id }, include: { items: true, payouts: true } });
    expect(order).toMatchObject({ currency: "CAD", fxRateMicros: 1_000_000, fxSpreadBps: 100 });
    const eurLine = order.items.find((i) => i.productId === pEur.id)!;
    expect(eurLine).toMatchObject({ priceCents: 15_538, listCurrency: "EUR", listPriceCents: 10_000, listFxRateMicros: 650_000 });
    expect(order.items.find((i) => i.productId === pCad.id)).toMatchObject({ priceCents: 5_000, listCurrency: "CAD" });
    expect(order.subtotalCents).toBe(5_000 + 2 * 15_538);
    expect(order.totalCents).toBe(order.subtotalCents + order.shippingCents + order.taxCents);
    expect(order.totalCadCents).toBe(order.totalCents);

    // The EUR supplier is paid its own prices, in EUR; shop orders carry no commission.
    const eurPayout = order.payouts.find((p) => p.supplierOrgId === eur.orgId)!;
    expect(eurPayout).toMatchObject({ currency: "EUR", fxRateMicros: 650_000, goodsCents: 20_000, commissionCents: 0, netCents: 20_000 });
    expect(order.payouts.find((p) => p.supplierOrgId === cad.orgId)).toMatchObject({ currency: "CAD", goodsCents: 5_000 });
  });

  it("orders in USD once ops enables it, storing the rate, the spread and the CAD ledger total", async () => {
    const [admin, cad, eur, buyer] = await Promise.all([makeUser("ADMIN"), supplier("CAD"), supplier("EUR"), makeUser()]);
    as(admin);
    // Enabling a currency needs its code typed back.
    expect((await patchSettings(json("PATCH", { key: "fx.orderCurrencies", value: ["CAD", "USD"] }))).status).toBe(400);
    expect((await patchSettings(json("PATCH", { key: "fx.orderCurrencies", value: ["CAD", "USD"], confirm: "usd" }))).status).toBe(200);
    // CAD can never be turned off.
    expect((await patchSettings(json("PATCH", { key: "fx.orderCurrencies", value: ["USD"] }))).status).toBe(400);

    const pCad = await listed(cad.u.id, 5_000, "CAD");
    const pEur = await listed(eur.u.id, 10_000, "EUR");
    await cartWith(buyer, [{ productId: pCad.id, quantity: 1 }, { productId: pEur.id, quantity: 2 }]);
    as(buyer);
    const res = await checkout(json("POST", { ...ship, currency: "USD" }));
    expect(res.status).toBe(200);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: (await res.json()).id }, include: { items: true, payouts: true } });
    expect(order).toMatchObject({ currency: "USD", fxRateMicros: 750_000, fxSpreadBps: 100 });
    expect(order.items.find((i) => i.productId === pCad.id)!.priceCents).toBe(3_788); // 50 CAD → USD + 1%
    expect(order.items.find((i) => i.productId === pEur.id)!.priceCents).toBe(11_654);
    expect(order.shippingCents).toBe(1_125); // the $15 CAD flat rate in USD
    expect(order.totalCadCents).toBe(Math.round(order.totalCents / 0.75));
    // Suppliers are still paid their own prices in their own currencies.
    expect(order.payouts.find((p) => p.supplierOrgId === cad.orgId)).toMatchObject({ currency: "CAD", goodsCents: 5_000 });
    expect(order.payouts.find((p) => p.supplierOrgId === eur.orgId)).toMatchObject({ currency: "EUR", goodsCents: 20_000 });
  });

  it("uses a changed spread for new orders only, and logs who changed it", async () => {
    const [admin, eur, buyer] = await Promise.all([makeUser("ADMIN"), supplier("EUR"), makeUser()]);
    const p = await listed(eur.u.id, 10_000, "EUR");
    as(buyer);
    await cartWith(buyer, [{ productId: p.id, quantity: 1 }]);
    const before = await (await checkout(json("POST", ship))).json();

    as(admin);
    expect((await patchSettings(json("PATCH", { key: "fx.spreadBps", value: 150 }))).status).toBe(200);
    expect((await patchSettings(json("PATCH", { key: "fx.spreadBps", value: 900 }))).status).toBe(400);

    as(buyer);
    await cartWith(buyer, [{ productId: p.id, quantity: 1 }]);
    const after = await (await checkout(json("POST", ship))).json();
    const [o1, o2] = await Promise.all([before.id, after.id].map((id) => prisma.order.findUniqueOrThrow({ where: { id }, include: { items: true } })));
    expect([o1.fxSpreadBps, o1.items[0].priceCents]).toEqual([100, 15_538]);
    expect([o2.fxSpreadBps, o2.items[0].priceCents]).toEqual([150, withSpread(10_000, "EUR", "CAD", { CAD: 1, ...RATES } as RateTable, 150)]);

    as(admin);
    const view = await (await getSettings()).json();
    expect(view.spreadBps).toBe(150);
    expect(view.history[0]).toMatchObject({ key: "fx.spreadBps", before: "100", after: "150" });
    expect(view.history[0].by).toContain(admin.email);
    as(buyer);
    expect((await getSettings()).status).toBe(403);
  });

  it("never moves an order, its lines or its payouts when the rates change later", async () => {
    const [eur, buyer] = await Promise.all([supplier("EUR"), makeUser()]);
    const p = await listed(eur.u.id, 10_000, "EUR");
    await cartWith(buyer, [{ productId: p.id, quantity: 3 }]);
    as(buyer);
    const { id } = await (await checkout(json("POST", ship))).json();
    const snapshot = await prisma.order.findUniqueOrThrow({ where: { id }, include: { items: true, payouts: true } });

    await storeRates({ EUR: 0.5, USD: 0.6 }, new Date(Date.now() + 60_000));
    await prisma.$transaction((tx) => syncPayouts(tx, id));
    const later = await prisma.order.findUniqueOrThrow({ where: { id }, include: { items: true, payouts: true } });
    expect(later.items.map((i) => i.priceCents)).toEqual(snapshot.items.map((i) => i.priceCents));
    expect(later.payouts.map((p) => [p.goodsCents, p.netCents, p.currency])).toEqual(snapshot.payouts.map((p) => [p.goodsCents, p.netCents, p.currency]));
    expect([later.totalCents, later.totalCadCents]).toEqual([snapshot.totalCents, snapshot.totalCadCents]);
    await storeRates(RATES, new Date(Date.now() + 120_000));
  });

  it("refuses a checkout touching a stale rate and emails ops once, while CAD checkouts still work", async () => {
    const [tr, cad, buyer] = await Promise.all([supplier("CAD"), supplier("CAD"), makeUser()]);
    await prisma.fxRate.deleteMany({ where: { currency: "TRY" } });
    await storeRates({ TRY: 32 }, new Date(Date.now() - 73 * HOUR));
    const pTry = await listed(tr.u.id, 100_000, "TRY");
    const pCad = await listed(cad.u.id, 2_000, "CAD");

    as(buyer);
    await cartWith(buyer, [{ productId: pTry.id, quantity: 1 }]);
    const refused = await checkout(json("POST", ship));
    expect(refused.status).toBe(503);
    expect((await refused.json()).error).toMatch(/Rates are being updated/);
    await checkout(json("POST", ship));
    expect(sent.filter((m) => m.subject.includes("stale"))).toHaveLength(1);

    await cartWith(buyer, [{ productId: pCad.id, quantity: 1 }]);
    expect((await checkout(json("POST", ship))).status).toBe(200);
    await storeRates({ TRY: 32 });
  });

  it("reads orders from before multi-currency as CAD at rate 1, paid as before", async () => {
    const [s, buyer] = await Promise.all([makeUser("SUPPLIER"), makeUser()]);
    const order = await makeOrder(buyer.id, [{ supplierId: s.id, priceCents: 4_000, quantity: 2 }]);
    expect(order).toMatchObject({ currency: "CAD", fxRateMicros: 1_000_000, fxSpreadBps: 0 });
    const { createPayouts } = await import("@/lib/payouts");
    await prisma.$transaction((tx) => createPayouts(tx, order.id));
    const [payout] = await prisma.supplierPayout.findMany({ where: { orderId: order.id } });
    expect(payout).toMatchObject({ currency: "CAD", goodsCents: 8_000, netCents: 8_000 });
  });
});

describe("quotes in another currency", () => {
  it("converts an awarded EUR quote into a CAD order and pays the supplier in EUR minus commission", async () => {
    process.env.COMMISSION_REQUEST_BPS = "800";
    const [eur, buyer] = await Promise.all([supplier("EUR"), makeUser()]);
    as(buyer);
    const r = await createRequest(
      json("POST", {
        title: "Fronius liners",
        shipCity: "Hamilton",
        shipRegion: "ON",
        closesAt: new Date(Date.now() + 3 * DAY).toISOString(),
        items: [{ description: "Torch liner 4.5 m", quantity: 4 }],
      })
    );
    const { id } = await r.json();
    const [item] = await prisma.requestItem.findMany({ where: { requestId: id } });

    as(eur.u);
    const q = await putQuote(
      json("PUT", {
        currency: "EUR",
        shippingCents: 2_000,
        leadTimeDays: 5,
        validUntil: new Date(Date.now() + 30 * DAY).toISOString(),
        lines: [{ requestItemId: item.id, quantity: 4, unitPriceCents: 2_500 }],
      }),
      ctx(id)
    );
    expect(q.status).toBe(200);
    const quote = await prisma.quote.findFirstOrThrow({ where: { requestId: id } });
    expect(quote.currency).toBe("EUR");

    as(buyer);
    const res = await award(json("POST", { quoteId: quote.id, ship }), ctx(id));
    expect(res.status).toBe(200);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: (await res.json()).orderId }, include: { items: true, payouts: true } });
    const rates = { CAD: 1, ...RATES } as RateTable;
    expect(order.currency).toBe("CAD");
    expect(order.items[0]).toMatchObject({ listCurrency: "EUR", listPriceCents: 2_500, priceCents: withSpread(2_500, "EUR", "CAD", rates, 100) });
    expect(order.shippingCents).toBe(withSpread(2_000, "EUR", "CAD", rates, 100));
    const expected = payoutAmounts(10_000, 2_000, 800);
    expect(order.payouts[0]).toMatchObject({ currency: "EUR", goodsCents: 10_000, freightCents: 2_000, commissionCents: expected.commissionCents, netCents: expected.netCents });
    // The order's commission is the EUR commission at the frozen rate, in CAD.
    expect(order.commissionCadCents).toBe(Math.round(expected.commissionCents / 0.65));
    expect(order.commissionCents).toBe(order.commissionCadCents);
  });
});

describe("rate refresh", () => {
  const provider = (rates: Record<string, number>, at = Math.floor(Date.now() / 1000) + 600) =>
    (async () => new Response(JSON.stringify({ result: "success", time_last_update_unix: at, rates: { CAD: 1, ...rates } }))) as unknown as typeof fetch;

  it("stores a day's rates once, rejects a broken feed, and skips while fresh", async () => {
    const bad = await refreshRates({ force: true, fetcher: provider({ ...RATES, AED: 3 }) });
    expect(bad.error).toMatch(/peg/);
    expect(sent.some((m) => m.subject.includes("rejected"))).toBe(true);

    const at = Math.floor(Date.now() / 1000) + 900;
    expect(await refreshRates({ force: true, fetcher: provider(RATES, at) })).toEqual({ stored: 4 });
    expect(await refreshRates({ force: true, fetcher: provider(RATES, at) })).toEqual({ stored: 4 });
    expect(await prisma.fxRate.count({ where: { asOf: new Date(at * 1000) } })).toBe(4);
    expect(await refreshRates({ fetcher: provider(RATES) })).toEqual({ stored: 0, skipped: "fresh" });
  });
});
