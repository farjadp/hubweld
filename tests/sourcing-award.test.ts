import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { effectiveStatus, maskContact, AWARD_WINDOW_DAYS } from "@/lib/requests";
import { makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendMailSafe: vi.fn(async () => {}),
}));

const { POST: createRequest } = await import("@/app/api/requests/route");
const { GET: getRequest } = await import("@/app/api/requests/[id]/route");
const { PUT: putQuote } = await import("@/app/api/requests/[id]/quote/route");
const { POST: award } = await import("@/app/api/requests/[id]/award/route");
const messages = await import("@/app/api/requests/[id]/quotes/[quoteId]/messages/route");
const { POST: askRevision } = await import("@/app/api/requests/[id]/quotes/[quoteId]/revision-request/route");

const DAY = 86_400_000;
type U = Awaited<ReturnType<typeof makeUser>>;
const as = (u: U) => (caller = { id: u.id, role: u.role, email: u.email, name: u.name });
const json = (method: string, body?: unknown) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const qctx = (id: string, quoteId: string) => ({ params: Promise.resolve({ id, quoteId }) });
const ship = { name: "Buyer Co", address: "1 Steel Rd", city: "Hamilton", region: "ON", country: "CA" };

async function supplier() {
  const u = await makeUser("SUPPLIER");
  await prisma.supplierProfile.create({ data: { userId: u.id, businessName: `${u.name} Supply`, approved: true } });
  return u;
}

async function fourLines(buyer: U) {
  as(buyer);
  const res = await createRequest(
    json("POST", {
      title: "Line 4 consumables",
      shipCity: "Hamilton",
      shipRegion: "ON",
      closesAt: new Date(Date.now() + 3 * DAY).toISOString(),
      items: [1, 2, 3, 4].map((n) => ({ description: `Part ${n}`, quantity: 10 })),
    })
  );
  expect(res.status).toBe(200);
  const { id } = await res.json();
  const items = await prisma.requestItem.findMany({ where: { requestId: id }, orderBy: { sortOrder: "asc" } });
  return { id, items };
}

const quote = (items: { id: string }[], unit: number, extra: Record<string, unknown> = {}) => ({
  shippingCents: 5_000,
  leadTimeDays: 5,
  validUntil: new Date(Date.now() + 30 * DAY).toISOString(),
  lines: items.map((it, i) => ({ requestItemId: it.id, quantity: 10, unitPriceCents: unit + i, leadTimeDays: 3 + i })),
  ...extra,
});

afterEach(() => {
  delete process.env.COMMISSION_REQUEST_BPS;
});

describe("sourcing v2.3", () => {
  it("awards line 1 to A and lines 2–3 to B in one order with two payouts and commission each; line 4 stays open", async () => {
    process.env.COMMISSION_REQUEST_BPS = "500";
    const [buyer, a, b] = [await makeUser(), await supplier(), await supplier()];
    const r = await fourLines(buyer);
    as(a);
    expect((await putQuote(json("PUT", quote(r.items, 1_000)), ctx(r.id))).status).toBe(200);
    as(b);
    expect((await putQuote(json("PUT", quote(r.items, 900)), ctx(r.id))).status).toBe(200);
    const [qa, qb] = await Promise.all([a, b].map((s) => prisma.quote.findFirstOrThrow({ where: { requestId: r.id, supplierId: s.id }, include: { lines: true } })));
    const line = (q: typeof qa, n: number) => q.lines.find((l) => l.requestItemId === r.items[n].id)!.id;

    as(buyer);
    const view = await (await getRequest(json("GET"), ctx(r.id))).json();
    expect(view.quotes[0].lines[2].leadTimeDays).toBe(5); // per line
    expect(view.quotes[0].lines[0].id).toBeTruthy();

    const res = await award(json("POST", { ship, lines: [{ quoteLineId: line(qa, 0) }, { quoteLineId: line(qb, 1) }, { quoteLineId: line(qb, 2) }] }), ctx(r.id));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.complete).toBe(false);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: body.orderId }, include: { items: true, payouts: true } });
    // Goods: A 10×1000; B 10×901 + 10×902. Freight once per supplier.
    expect(order.subtotalCents).toBe(10_000 + 9_010 + 9_020);
    expect(order.shippingCents).toBe(10_000);
    expect(order.items).toHaveLength(3);
    expect(order.payouts).toHaveLength(2);
    const pa = order.payouts.find((p) => p.supplierId === a.id)!;
    const pb = order.payouts.find((p) => p.supplierId === b.id)!;
    expect(pa).toMatchObject({ goodsCents: 10_000, freightCents: 5_000, commissionCents: 500 });
    expect(pb).toMatchObject({ goodsCents: 18_030, freightCents: 5_000, commissionCents: 902 });

    const req = await prisma.request.findUniqueOrThrow({ where: { id: r.id }, include: { items: true } });
    expect(req.status).toBe("PARTIALLY_AWARDED");
    expect(req.items.filter((i) => i.awardedQuoteLineId)).toHaveLength(3);
    // Both quotes are accepted (names revealed); line 4 can still be awarded, freight not charged again.
    const after = await (await getRequest(json("GET"), ctx(r.id))).json();
    expect(after.quotes.every((q: { supplierId: string | null }) => q.supplierId)).toBe(true);
    expect(after.items[3].awarded).toBe(false);
    const res4 = await award(json("POST", { ship, lines: [{ quoteLineId: line(qa, 3) }] }), ctx(r.id));
    expect(res4.status).toBe(200);
    const o2 = await prisma.order.findUniqueOrThrow({ where: { id: (await res4.json()).orderId } });
    expect(o2.shippingCents).toBe(0);
    expect((await prisma.request.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("AWARDED");
  });

  it("two simultaneous awards of the same line: exactly one wins", async () => {
    const [buyer, a, b] = [await makeUser(), await supplier(), await supplier()];
    const r = await fourLines(buyer);
    as(a);
    await putQuote(json("PUT", quote(r.items, 1_000)), ctx(r.id));
    as(b);
    await putQuote(json("PUT", quote(r.items, 900)), ctx(r.id));
    const lines = await prisma.quoteLine.findMany({ where: { requestItemId: r.items[0].id } });
    expect(lines).toHaveLength(2);
    as(buyer);
    const results = await Promise.all(lines.map((l) => award(json("POST", { ship, lines: [{ quoteLineId: l.id }] }), ctx(r.id))));
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(await prisma.order.count({ where: { source: "REQUEST", sourceId: r.id } })).toBe(1);
    // Two lines for one request line in one award are refused too.
    expect((await award(json("POST", { ship, lines: lines.map((l) => ({ quoteLineId: l.id })) }), ctx(r.id))).status).toBe(400);
  });

  it("an all-or-nothing quote cannot be split", async () => {
    const [buyer, a] = [await makeUser(), await supplier()];
    const r = await fourLines(buyer);
    as(a);
    await putQuote(json("PUT", quote(r.items, 1_000, { allowPartial: false })), ctx(r.id));
    const q = await prisma.quote.findFirstOrThrow({ where: { requestId: r.id }, include: { lines: true } });
    as(buyer);
    expect((await award(json("POST", { ship, lines: [{ quoteLineId: q.lines[0].id }] }), ctx(r.id))).status).toBe(400);
    expect((await award(json("POST", { ship, lines: q.lines.map((l) => ({ quoteLineId: l.id })) }), ctx(r.id))).status).toBe(200);
  });

  it("a revision keeps the previous version visible, clears a revision request, and the award uses the current one", async () => {
    const [buyer, a] = [await makeUser(), await supplier()];
    const r = await fourLines(buyer);
    as(a);
    await putQuote(json("PUT", quote(r.items.slice(0, 1), 1_000)), ctx(r.id));
    const q = await prisma.quote.findFirstOrThrow({ where: { requestId: r.id } });

    as(buyer);
    expect((await askRevision(json("POST", { message: "Can you do better on price?" }), qctx(r.id, q.id))).status).toBe(200);
    expect((await prisma.quote.findUniqueOrThrow({ where: { id: q.id } })).revisionRequestedAt).not.toBeNull();

    as(a);
    await putQuote(json("PUT", quote(r.items.slice(0, 1), 800)), ctx(r.id));
    const revised = await prisma.quote.findUniqueOrThrow({ where: { id: q.id }, include: { lines: true } });
    expect(revised).toMatchObject({ revision: 2, revisionRequestedAt: null, subtotalCents: 8_000 });

    as(buyer);
    const view = await (await getRequest(json("GET"), ctx(r.id))).json();
    expect(view.quotes[0].revisions).toEqual([expect.objectContaining({ revision: 1, totalCents: 15_000 })]);
    const res = await award(json("POST", { ship, lines: [{ quoteLineId: revised.lines[0].id }] }), ctx(r.id));
    const order = await prisma.order.findUniqueOrThrow({ where: { id: (await res.json()).orderId } });
    expect(order.subtotalCents).toBe(8_000);
  });

  it("masks an email or phone the other side wrote until the award; strangers get 404", async () => {
    expect(maskContact("mail bob@shop.ca or call (905) 555-1234; part 4075177")).toBe(
      "mail [email hidden until award] or call [phone hidden until award]; part 4075177"
    );
    const [buyer, a, stranger] = [await makeUser(), await supplier(), await supplier()];
    const r = await fourLines(buyer);
    as(a);
    await putQuote(json("PUT", quote(r.items, 1_000)), ctx(r.id));
    const q = await prisma.quote.findFirstOrThrow({ where: { requestId: r.id } });
    expect((await messages.POST(json("POST", { body: "Write to sales@supplier.ca" }), qctx(r.id, q.id))).status).toBe(201);

    as(buyer);
    const seen = await (await messages.GET(json("GET"), qctx(r.id, q.id))).json();
    expect(seen.messages[0].body).toBe("Write to [email hidden until award]");
    await messages.POST(json("POST", { body: "Is this the 400 A version?" }), qctx(r.id, q.id));

    as(a);
    const mine = await (await messages.GET(json("GET"), qctx(r.id, q.id))).json();
    expect(mine.messages.map((m: { body: string; mine: boolean }) => [m.mine, m.body])).toEqual([
      [true, "Write to sales@supplier.ca"],
      [false, "Is this the 400 A version?"],
    ]);

    as(stranger);
    expect((await messages.GET(json("GET"), qctx(r.id, q.id))).status).toBe(404);

    as(buyer);
    await award(json("POST", { ship, quoteId: q.id }), ctx(r.id));
    const afterAward = await (await messages.GET(json("GET"), qctx(r.id, q.id))).json();
    expect(afterAward.messages[0].body).toBe("Write to sales@supplier.ca");
  });

  it("a partly awarded request takes quotes until the close and ends AWARDED after the window", () => {
    const now = new Date();
    const closesAt = new Date(now.getTime() + DAY);
    expect(effectiveStatus({ status: "PARTIALLY_AWARDED", closesAt }, now)).toBe("PARTIALLY_AWARDED");
    expect(effectiveStatus({ status: "PARTIALLY_AWARDED", closesAt }, new Date(closesAt.getTime() + (AWARD_WINDOW_DAYS + 1) * DAY))).toBe("AWARDED");
  });
});
