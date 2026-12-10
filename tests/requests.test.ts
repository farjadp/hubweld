import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { settleInvoice } from "@/lib/invoices";
import { effectiveStatus, quoteProblem, AWARD_WINDOW_DAYS, type QuoteInput } from "@/lib/requests";
import { makeProduct, makeUser } from "./factory";

// Route handlers call getCurrentUser(); tests decide who is calling.
let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));

const { POST: createRequest } = await import("@/app/api/requests/route");
const { GET: getRequest } = await import("@/app/api/requests/[id]/route");
const { PUT: putQuote } = await import("@/app/api/requests/[id]/quote/route");
const { POST: award } = await import("@/app/api/requests/[id]/award/route");
const { POST: cancel } = await import("@/app/api/requests/[id]/cancel/route");

const DAY = 86_400_000;
const as = (u: { id: string; role: string; email: string; name: string }) => (caller = u);
const json = (method: string, body?: unknown) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function supplier(approved = true) {
  const u = await makeUser("SUPPLIER");
  await prisma.supplierProfile.create({ data: { userId: u.id, businessName: `${u.name} Supply`, approved } });
  return u;
}

async function postRequest(buyer: Awaited<ReturnType<typeof makeUser>>, extra: Record<string, unknown> = {}) {
  as(buyer);
  const res = await createRequest(
    json("POST", {
      title: "ER70S-6 wire and nozzles",
      shipCity: "Hamilton",
      shipRegion: "ON",
      closesAt: new Date(Date.now() + 3 * DAY).toISOString(),
      items: [
        { description: "ER70S-6 0.035 MIG wire, 33 lb spool", quantity: 10, conditions: ["NEW"] },
        { description: "Contact tips 0.035", quantity: 100 },
        { description: "Gas nozzles", quantity: 20, conditions: ["NEW", "USED"] },
      ],
      ...extra,
    })
  );
  expect(res.status).toBe(200);
  const { id } = await res.json();
  const items = await prisma.requestItem.findMany({ where: { requestId: id }, orderBy: { sortOrder: "asc" } });
  return { id, items };
}

const quoteBody = (items: { id: string }[], prices: number[], extra: Partial<QuoteInput> = {}) => ({
  shippingCents: 8_000,
  leadTimeDays: 5,
  validUntil: new Date(Date.now() + 30 * DAY).toISOString(),
  lines: prices.map((p, i) => ({ requestItemId: items[i].id, quantity: 1, unitPriceCents: p })),
  ...extra,
});

const ship = { name: "Buyer Co", address: "1 Steel Rd", city: "Hamilton", region: "ON", country: "CA" };

afterEach(() => {
  delete process.env.COMMISSION_REQUEST_BPS;
});

beforeAll(() => {
  // Push sends are fire-and-forget and find no device tokens in the test DB.
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("effectiveStatus", () => {
  const closesAt = new Date("2026-11-20T12:00:00Z");
  it("is OPEN before the close, CLOSED after, CANCELLED after the award window", () => {
    expect(effectiveStatus({ status: "OPEN", closesAt }, new Date(closesAt.getTime() - 1))).toBe("OPEN");
    expect(effectiveStatus({ status: "OPEN", closesAt }, closesAt)).toBe("CLOSED");
    expect(effectiveStatus({ status: "CLOSED", closesAt }, new Date(closesAt.getTime() + AWARD_WINDOW_DAYS * DAY))).toBe("CANCELLED");
  });
  it("never changes an awarded or cancelled request", () => {
    const later = new Date(closesAt.getTime() + 90 * DAY);
    expect(effectiveStatus({ status: "AWARDED", closesAt }, later)).toBe("AWARDED");
    expect(effectiveStatus({ status: "CANCELLED", closesAt }, later)).toBe("CANCELLED");
  });
});

describe("quoteProblem", () => {
  const closesAt = new Date(Date.now() + DAY);
  const req = { acceptSubstitute: false, closesAt, items: [{ id: "a", quantity: 5, conditions: "NEW" }] };
  const q = (line: Partial<QuoteInput["lines"][number]>, validDays = 30): QuoteInput => ({
    shippingCents: 0,
    leadTimeDays: 1,
    note: "",
    allowPartial: true,
    validUntil: new Date(Date.now() + validDays * DAY),
    lines: [{ requestItemId: "a", quantity: 1, unitPriceCents: 100, condition: "NEW", brand: "", partNumber: "", isSubstitute: false, countryOfOrigin: "", ...line }],
  });
  it.each([
    ["an unknown item", { requestItemId: "x" }, "does not belong"],
    ["more than asked", { quantity: 6 }, "more than the 5"],
    ["an unaccepted condition", { condition: "USED" as const }, "does not accept used"],
    ["a substitute when not allowed", { isSubstitute: true }, "without substitutes"],
    ["someone else's product", { productId: "p1" }, "one of your own"],
  ])("refuses %s", (_name, line, msg) => {
    expect(quoteProblem(req, q(line), new Set())).toContain(msg);
  });
  it("needs the quote valid a week past the close", () => {
    expect(quoteProblem(req, q({}, 3), new Set())).toContain("a week after the request closes");
    expect(quoteProblem(req, q({}, 30), new Set())).toBeNull();
  });
});

describe("Request Board routes", () => {
  // Criterion 1
  it("computes the quote subtotal on the server, whatever total the client sends", async () => {
    const [buyer, s] = [await makeUser(), await supplier()];
    const r = await postRequest(buyer);
    as(s);
    const res = await putQuote(json("PUT", { ...quoteBody(r.items, [12_000, 450]), subtotalCents: 1, totalCents: 1 }), ctx(r.id));
    expect(res.status).toBe(200);
    const q = await prisma.quote.findFirstOrThrow({ where: { requestId: r.id } });
    expect(q.subtotalCents).toBe(12_450);
  });

  // Criterion 2
  it("refuses an unapproved supplier", async () => {
    const [buyer, s] = [await makeUser(), await supplier(false)];
    const r = await postRequest(buyer);
    as(s);
    const res = await putQuote(json("PUT", quoteBody(r.items, [100])), ctx(r.id));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain("awaiting approval");
  });

  it("refuses a supplier quoting its own request", async () => {
    const s = await supplier();
    const r = await postRequest(s);
    const res = await putQuote(json("PUT", quoteBody(r.items, [100])), ctx(r.id));
    expect(res.status).toBe(404);
  });

  // Criterion 3
  it("lets exactly one of two simultaneous awards win", async () => {
    const [buyer, s1, s2] = [await makeUser(), await supplier(), await supplier()];
    const r = await postRequest(buyer);
    as(s1);
    await putQuote(json("PUT", quoteBody(r.items, [1_000])), ctx(r.id));
    as(s2);
    await putQuote(json("PUT", quoteBody(r.items, [900])), ctx(r.id));
    const quotes = await prisma.quote.findMany({ where: { requestId: r.id } });

    as(buyer);
    const results = await Promise.allSettled(quotes.map((q) => award(json("POST", { quoteId: q.id, ship }), ctx(r.id))));
    const ok = results.filter((x) => x.status === "fulfilled" && x.value.status === 200);
    expect(ok).toHaveLength(1);
    expect(await prisma.order.count({ where: { source: "REQUEST", sourceId: r.id } })).toBe(1);

    // And again afterwards, sequentially: still refused.
    const again = await award(json("POST", { quoteId: quotes[0].id, ship }), ctx(r.id));
    expect(again.status).toBe(409);
  });

  // Criterion 4
  it("refuses a quote after the close, before any cron has run", async () => {
    const [buyer, s] = [await makeUser(), await supplier()];
    const r = await postRequest(buyer);
    await prisma.request.update({ where: { id: r.id }, data: { closesAt: new Date(Date.now() - 1000) } });
    as(s);
    const res = await putQuote(json("PUT", quoteBody(r.items, [100], { validUntil: new Date(Date.now() + 30 * DAY) as any })), ctx(r.id));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Request is closed");
  });

  // Criterion 5 and 9
  it("turns an award into an order that invoices and pays like any other, with commission off the payout", async () => {
    process.env.COMMISSION_REQUEST_BPS = "500";
    const [buyer, s] = [await makeUser(), await supplier()];
    const r = await postRequest(buyer);
    as(s);
    await putQuote(json("PUT", quoteBody(r.items, [100_000], { shippingCents: 8_000 })), ctx(r.id));
    const quote = await prisma.quote.findFirstOrThrow({ where: { requestId: r.id } });

    as(buyer);
    const res = await award(json("POST", { quoteId: quote.id, ship }), ctx(r.id));
    expect(res.status).toBe(200);
    const { orderId } = await res.json();
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payouts: true, items: true } });
    expect(order).toMatchObject({ source: "REQUEST", sourceId: r.id, status: "PENDING", subtotalCents: 100_000, shippingCents: 8_000, commissionBps: 500 });
    // ON 13% on goods + freight; the commission does not touch the buyer's total.
    expect(order.taxCents).toBe(14_040);
    expect(order.totalCents).toBe(108_000 + 14_040);
    expect(order.payouts[0]).toMatchObject({ status: "ON_HOLD", grossCents: 108_000, commissionCents: 5_000, netCents: 103_000 });

    const admin = await makeUser("ADMIN");
    const inv = await prisma.invoice.create({ data: { number: `INV-R-${orderId}`, orderId, amountCents: order.totalCents } });
    await prisma.payment.create({ data: { invoiceId: inv.id, method: "BANK_TRANSFER", amountCents: order.totalCents, paidAt: new Date(), recordedById: admin.id } });
    await prisma.$transaction((tx) => settleInvoice(tx, inv.id));
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("PAID");
    expect((await prisma.request.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("AWARDED");
  });

  // Criterion 6
  it("fails the whole award when a linked product lacks the stock", async () => {
    const [buyer, s] = [await makeUser(), await supplier()];
    const product = await makeProduct(s.id, { stock: 3 });
    const r = await postRequest(buyer);
    as(s);
    const body = quoteBody(r.items, [500]);
    body.lines[0] = { ...body.lines[0], quantity: 5, productId: product.id } as any;
    expect((await putQuote(json("PUT", body), ctx(r.id))).status).toBe(200);
    const quote = await prisma.quote.findFirstOrThrow({ where: { requestId: r.id } });

    as(buyer);
    const res = await award(json("POST", { quoteId: quote.id, ship }), ctx(r.id));
    expect(res.status).toBe(409);
    expect(await prisma.order.count({ where: { sourceId: r.id } })).toBe(0);
    expect((await prisma.request.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("OPEN");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock).toBe(3);
  });

  // Criterion 7
  it("rejects every open quote when the buyer cancels", async () => {
    const [buyer, s1, s2] = [await makeUser(), await supplier(), await supplier()];
    const r = await postRequest(buyer);
    for (const s of [s1, s2]) {
      as(s);
      await putQuote(json("PUT", quoteBody(r.items, [100])), ctx(r.id));
    }
    as(buyer);
    expect((await cancel(json("POST"), ctx(r.id))).status).toBe(200);
    const statuses = (await prisma.quote.findMany({ where: { requestId: r.id } })).map((q) => q.status);
    expect(statuses).toEqual(["REJECTED", "REJECTED"]);
  });

  // Criterion 8 and anonymity
  it("never shows a supplier another supplier's quote, and hides names from the buyer until the award", async () => {
    const [buyer, s1, s2] = [await makeUser(), await supplier(), await supplier()];
    const r = await postRequest(buyer, { targetPriceDollars: 999 });
    as(s1);
    await putQuote(json("PUT", quoteBody(r.items, [11_111])), ctx(r.id));
    as(s2);
    await putQuote(json("PUT", quoteBody(r.items, [22_222])), ctx(r.id));

    const asS2 = await (await getRequest(json("GET"), ctx(r.id))).text();
    expect(asS2).toContain("22222");
    expect(asS2).not.toContain("11111");
    expect(asS2).not.toContain(s1.id);
    expect(JSON.parse(asS2).targetPriceDollars).toBeNull(); // not public

    as(buyer);
    const view = await (await getRequest(json("GET"), ctx(r.id))).json();
    expect(view.quotes.map((q: any) => q.label)).toEqual(["Supplier A", "Supplier B"]);
    expect(view.quotes.every((q: any) => q.supplierId === null)).toBe(true);
    expect(JSON.stringify(view)).not.toContain(s1.name);

    await award(json("POST", { quoteId: view.quotes[1].id, ship }), ctx(r.id));
    const after = await (await getRequest(json("GET"), ctx(r.id))).json();
    expect(after.quotes.find((q: any) => q.id === view.quotes[1].id).supplierId).toBe(s2.id);
    expect(after.quotes.find((q: any) => q.id === view.quotes[0].id).supplierId).toBeNull();
  });

  it("hides a request from a stranger and from a blocked supplier", async () => {
    const [buyer, s, stranger] = [await makeUser(), await supplier(), await makeUser()];
    const r = await postRequest(buyer);
    as(stranger);
    expect((await getRequest(json("GET"), ctx(r.id))).status).toBe(404);
    await prisma.userBlock.create({ data: { blockerId: buyer.id, blockedId: s.id } });
    as(s);
    expect((await getRequest(json("GET"), ctx(r.id))).status).toBe(404);
    expect((await putQuote(json("PUT", quoteBody(r.items, [100])), ctx(r.id))).status).toBe(404);
  });

  it("refuses welders posting requests", async () => {
    const w = await makeUser("WELDER");
    as(w);
    const res = await createRequest(json("POST", { title: "x" }));
    expect(res.status).toBe(403);
  });
});
