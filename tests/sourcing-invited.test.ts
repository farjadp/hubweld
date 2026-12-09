import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { ensurePersonalOrg } from "@/lib/org";
import { makeProduct, makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
const mails: Array<{ to: string | string[]; subject: string }> = [];
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendMail: vi.fn(async (m: { to: string; subject: string }) => {
    mails.push(m);
    return { ok: true };
  }),
  sendMailSafe: vi.fn(async (m: { to: string; subject: string }) => {
    mails.push(m);
  }),
}));

const { GET: board, POST: createRequest } = await import("@/app/api/requests/route");
const { GET: getRequest } = await import("@/app/api/requests/[id]/route");
const { PUT: putQuote } = await import("@/app/api/requests/[id]/quote/route");
const { POST: decline } = await import("@/app/api/requests/[id]/decline/route");
const { POST: openNow } = await import("@/app/api/requests/[id]/open/route");
const { POST: requestQuote } = await import("@/app/api/products/[id]/request-quote/route");
const { POST: cartToRequest } = await import("@/app/api/cart/to-request/route");

type U = Awaited<ReturnType<typeof makeUser>>;
const as = (u: U) => { caller = { id: u.id, role: u.role, email: u.email, name: u.name }; };
const json = (method: string, body?: unknown) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const DAY = 86_400_000;

async function supplier() {
  const u = await makeUser("SUPPLIER");
  await prisma.supplierProfile.create({ data: { userId: u.id, businessName: `${u.name} Supply`, approved: true } });
  const orgId = await ensurePersonalOrg(u.id);
  await prisma.organization.update({ where: { id: orgId }, data: { isSupplier: true, supplierApprovedAt: new Date() } });
  return { u, orgId };
}

const base = (extra: Record<string, unknown> = {}) => ({
  title: "Torch consumables",
  shipCity: "Hamilton",
  shipRegion: "ON",
  closesAt: new Date(Date.now() + 3 * DAY).toISOString(),
  items: [{ description: "Contact tip 0.035", quantity: 50 }],
  ...extra,
});

const quote = (itemId: string) => ({
  shippingCents: 1_000,
  leadTimeDays: 3,
  validUntil: new Date(Date.now() + 20 * DAY).toISOString(),
  lines: [{ requestItemId: itemId, quantity: 50, unitPriceCents: 120 }],
});

beforeAll(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("invited requests", () => {
  it("hides an invited request from everyone else until it opens to all, then shows it", async () => {
    const [buyer, invited, outsider] = await Promise.all([makeUser(), supplier(), supplier()]);
    as(buyer);
    const later = new Date(Date.now() + 2 * DAY);
    const res = await createRequest(json("POST", base({ visibility: "INVITED", invites: [invited.orgId], openToAllAfter: later.toISOString() })));
    expect(res.status).toBe(200);
    const { id, number } = await res.json();
    expect(number).toMatch(/^RQ-\d{4}-\d{4}$/);
    const [item] = await prisma.requestItem.findMany({ where: { requestId: id } });
    expect(mails.some((m) => m.to === invited.u.email && m.subject.includes(number))).toBe(true);

    // The outsider: not on the board, 404 on the page, cannot quote or decline.
    as(outsider.u);
    expect((await (await board(json("GET"))).json()).requests.map((r: { id: string }) => r.id)).not.toContain(id);
    expect((await getRequest(json("GET"), ctx(id))).status).toBe(404);
    expect((await putQuote(json("PUT", quote(item.id)), ctx(id))).status).toBe(404);
    expect((await decline(json("POST", { reason: "NO_STOCK" }), ctx(id))).status).toBe(404);

    // The invited supplier sees it, flagged as an invite; opening it marks it viewed.
    as(invited.u);
    const row = (await (await board(json("GET"))).json()).requests.find((r: { id: string }) => r.id === id);
    expect(row).toMatchObject({ invite: "INVITED", number });
    expect((await getRequest(json("GET"), ctx(id))).status).toBe(200);
    expect((await prisma.requestInvite.findFirstOrThrow({ where: { requestId: id } })).status).toBe("VIEWED");

    // Once openToAllAfter passes, everyone approved can see and quote.
    await prisma.request.update({ where: { id }, data: { openToAllAfter: new Date(Date.now() - 1000) } });
    as(outsider.u);
    expect((await (await board(json("GET"))).json()).requests.map((r: { id: string }) => r.id)).toContain(id);
    expect((await putQuote(json("PUT", quote(item.id)), ctx(id))).status).toBe(200);
  });

  it("lets the buyer open it to everyone at once, and refuses bad invites", async () => {
    const [buyer, invited, outsider, unapproved] = await Promise.all([makeUser(), supplier(), supplier(), makeUser("SUPPLIER")]);
    as(buyer);
    const buyerOrg = await ensurePersonalOrg(buyer.id);
    expect((await createRequest(json("POST", base({ visibility: "INVITED", invites: [] })))).status).toBe(400);
    expect((await createRequest(json("POST", base({ visibility: "INVITED", invites: [buyerOrg] })))).status).toBe(400);
    expect((await createRequest(json("POST", base({ visibility: "INVITED", invites: [await ensurePersonalOrg(unapproved.id)] })))).status).toBe(400);
    expect((await createRequest(json("POST", base({ invites: [invited.orgId] })))).status).toBe(400);

    const { id } = await (await createRequest(json("POST", base({ visibility: "INVITED", invites: [invited.orgId] })))).json();
    as(outsider.u);
    expect((await getRequest(json("GET"), ctx(id))).status).toBe(404);
    expect((await openNow(json("POST"), ctx(id))).status).toBe(404);
    as(buyer);
    expect((await openNow(json("POST"), ctx(id))).status).toBe(200);
    as(outsider.u);
    expect((await getRequest(json("GET"), ctx(id))).status).toBe(200);
  });

  it("records a decline with its reason for the buyer, and a later quote replaces it", async () => {
    const [buyer, a, b] = await Promise.all([makeUser(), supplier(), supplier()]);
    as(buyer);
    const { id } = await (await createRequest(json("POST", base({ visibility: "INVITED", invites: [a.orgId, b.orgId] })))).json();
    const [item] = await prisma.requestItem.findMany({ where: { requestId: id } });

    as(a.u);
    expect((await decline(json("POST", { reason: "BOGUS" }), ctx(id))).status).toBe(400);
    expect((await decline(json("POST", { reason: "NO_STOCK", note: "Back in March" }), ctx(id))).status).toBe(200);

    as(buyer);
    const view = await (await getRequest(json("GET"), ctx(id))).json();
    expect(view.invites).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ orgId: a.orgId, status: "DECLINED", declineReason: "NO_STOCK", declineNote: "Back in March" }),
        expect.objectContaining({ orgId: b.orgId, status: "INVITED" }),
      ])
    );

    as(b.u);
    expect((await putQuote(json("PUT", quote(item.id)), ctx(id))).status).toBe(200);
    // A supplier that quoted withdraws rather than declines.
    expect((await decline(json("POST", { reason: "PRICE" }), ctx(id))).status).toBe(409);
    as(a.u);
    expect((await putQuote(json("PUT", quote(item.id)), ctx(id))).status).toBe(200);
    const invites = await prisma.requestInvite.findMany({ where: { requestId: id } });
    expect(invites.map((i) => i.status).sort()).toEqual(["QUOTED", "QUOTED"]);
    expect(invites.find((i) => i.supplierOrgId === a.orgId)!.declineReason).toBe("");

    // A supplier sees only its own invite, never the other invitees.
    const own = await (await getRequest(json("GET"), ctx(id))).json();
    expect(own.invites).toHaveLength(1);
  });

  it("numbers requests in sequence within the year", async () => {
    const buyer = await makeUser();
    as(buyer);
    const a = await (await createRequest(json("POST", base()))).json();
    const b = await (await createRequest(json("POST", base()))).json();
    const n = (s: string) => Number(s.split("-")[2]);
    expect(n(b.number)).toBe(n(a.number) + 1);
  });
});

describe("product page and cart entry points", () => {
  it("asks the seller of a product for a quote, linked to the product", async () => {
    const [buyer, seller] = await Promise.all([makeUser(), supplier()]);
    const p = await makeProduct(seller.u.id, { organizationId: seller.orgId });
    await prisma.product.update({ where: { id: p.id }, data: { partNumber: "4,075,177", partKey: "4075177", condition: "USED_TESTED" } });

    as(seller.u);
    expect((await requestQuote(json("POST", { quantity: 5, shipCity: "Hamilton" }), ctx(p.id))).status).toBe(400);

    as(buyer);
    const res = await requestQuote(json("POST", { quantity: 40, shipCity: "Hamilton", shipRegion: "ON", note: "Price for 40?" }), ctx(p.id));
    expect(res.status).toBe(200);
    const r = await prisma.request.findUniqueOrThrow({ where: { id: (await res.json()).id }, include: { items: true, invites: true } });
    expect(r).toMatchObject({ visibility: "INVITED", origin: "PRODUCT", openToAllAfter: null, description: "Price for 40?" });
    expect(r.items).toEqual([expect.objectContaining({ productId: p.id, quantity: 40, partKey: "4075177", conditions: "USED" })]);
    expect(r.invites.map((i) => i.supplierOrgId)).toEqual([seller.orgId]);
  });

  it("turns a cart into one invited request per seller and empties those lines", async () => {
    const [buyer, s1, s2] = await Promise.all([makeUser(), supplier(), supplier()]);
    const [p1, p2, p3] = await Promise.all([
      makeProduct(s1.u.id, { organizationId: s1.orgId }),
      makeProduct(s1.u.id, { organizationId: s1.orgId }),
      makeProduct(s2.u.id, { organizationId: s2.orgId }),
    ]);
    const cart = await prisma.cart.create({ data: { userId: buyer.id } });
    await prisma.cartItem.createMany({
      data: [
        { cartId: cart.id, productId: p1.id, quantity: 2 },
        { cartId: cart.id, productId: p2.id, quantity: 3 },
        { cartId: cart.id, productId: p3.id, quantity: 1 },
      ],
    });
    as(buyer);
    const res = await cartToRequest(json("POST", { shipCity: "Hamilton", openToAllAfterHours: 24 }));
    expect(res.status).toBe(200);
    const { requests } = await res.json();
    expect(requests).toHaveLength(2);
    const rows = await prisma.request.findMany({ where: { id: { in: requests.map((r: { id: string }) => r.id) } }, include: { items: true, invites: true } });
    const forS1 = rows.find((r) => r.invites[0].supplierOrgId === s1.orgId)!;
    expect(forS1.items.map((i) => [i.productId, i.quantity]).sort()).toEqual([[p1.id, 2], [p2.id, 3]].sort());
    expect(forS1).toMatchObject({ origin: "CART", visibility: "INVITED" });
    expect(forS1.openToAllAfter!.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    expect(await prisma.cartItem.count({ where: { cartId: cart.id } })).toBe(0);
    expect((await cartToRequest(json("POST", { shipCity: "Hamilton" }))).status).toBe(400);
  });
});
