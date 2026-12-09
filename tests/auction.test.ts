import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { ensurePersonalOrg } from "@/lib/org";
import { auctionForViewer, auctionInclude, effectiveStatus, softClose, winnerTotal } from "@/lib/auction";
import { makeProduct, makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendMailSafe: vi.fn(async () => {}),
}));

const { POST: create } = await import("@/app/api/auctions/route");
const { GET: getOne } = await import("@/app/api/auctions/[id]/route");
const { PUT: bid } = await import("@/app/api/auctions/[id]/bid/route");
const { POST: withdraw } = await import("@/app/api/auctions/[id]/bid/withdraw/route");
const { POST: award } = await import("@/app/api/auctions/[id]/award/route");
const { POST: cancel } = await import("@/app/api/auctions/[id]/cancel/route");
const { GET: cron } = await import("@/app/api/cron/close-auctions/route");

type U = Awaited<ReturnType<typeof makeUser>>;
const as = (u: U) => { caller = { id: u.id, role: u.role, email: u.email, name: u.name }; };
const req = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const p = (id: string) => ({ params: Promise.resolve({ id }) });
const HOUR = 3_600_000;

async function seller(approved = true) {
  const u = await makeUser("SUPPLIER");
  const orgId = await ensurePersonalOrg(u.id);
  await prisma.organization.update({ where: { id: orgId }, data: { isSupplier: true, supplierApprovedAt: approved ? new Date() : null } });
  return { u, orgId };
}

function lot(extra: Record<string, unknown> = {}) {
  return {
    title: "Surplus MIG wire, 40 spools",
    location: "Hamilton, ON",
    shipRegion: "ON",
    openingBidDollars: 1000,
    reserveDollars: 1500,
    closesAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    items: [{ description: "ER70S-6 0.035 33 lb spool", quantity: 40, condition: "NEW_SURPLUS" }],
    ...extra,
  };
}

async function listLot(s: { u: U }, extra: Record<string, unknown> = {}) {
  as(s.u);
  const res = await create(req("POST", lot(extra)));
  expect(res.status).toBe(201);
  return (await res.json()).id as string;
}

/** Move a lot's clock instead of waiting: closes (and deadline) relative to now. */
async function closeAt(id: string, closesInMs: number, deadlineInMs = closesInMs + 5 * 86_400_000) {
  await prisma.auction.update({ where: { id }, data: { closesAt: new Date(Date.now() + closesInMs), awardDeadline: new Date(Date.now() + deadlineInMs) } });
}

beforeAll(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  process.env.CRON_SECRET = "test-cron";
});
afterEach(() => {
  delete process.env.BUYER_PREMIUM_AUCTION_BPS;
});

describe("rules", () => {
  it("effective status, soft close and the winner's total", () => {
    const now = new Date();
    const t = (h: number) => new Date(now.getTime() + h * HOUR);
    expect(effectiveStatus({ status: "LIVE", closesAt: t(1), awardDeadline: t(121) }, now)).toBe("LIVE");
    expect(effectiveStatus({ status: "LIVE", closesAt: t(-1), awardDeadline: t(119) }, now)).toBe("CLOSED");
    expect(effectiveStatus({ status: "CLOSED", closesAt: t(-200), awardDeadline: t(-1) }, now)).toBe("UNSOLD");
    expect(softClose(t(1), 0, now)).toBeNull();
    const five = new Date(now.getTime() + 5 * 60_000);
    expect(softClose(five, 0, now)).toEqual({ closesAt: new Date(five.getTime() + 10 * 60_000), softCloseCount: 1 });
    expect(softClose(five, 6, now)).toBeNull();
    expect(winnerTotal(200_000, 1000, 0.13)).toEqual({ premiumCents: 20_000, taxCents: 28_600, totalCents: 248_600 });
  });
});

describe("surplus auction", () => {
  it("only an approved supplier lists; bids below the opening, on one's own lot, or after the close are refused", async () => {
    const [unapproved, s, buyer] = await Promise.all([seller(false), seller(), makeUser()]);
    as(unapproved.u);
    expect((await create(req("POST", lot()))).status).toBe(403);
    const id = await listLot(s);

    as(buyer);
    expect((await bid(req("PUT", { amountDollars: 999 }), p(id))).status).toBe(400);
    as(s.u);
    expect((await bid(req("PUT", { amountDollars: 2000 }), p(id))).status).toBe(403);
    as(buyer);
    expect((await bid(req("PUT", { amountDollars: 1500 }), p(id))).status).toBe(200);
    expect((await bid(req("PUT", { amountDollars: 1200 }), p(id))).status).toBe(400); // lower than own bid
    await closeAt(id, -1000);
    // Past the close, before any cron run.
    expect((await bid(req("PUT", { amountDollars: 5000 }), p(id))).status).toBe(400);
    expect((await withdraw(req("POST"), p(id))).status).toBe(400);
  });

  it("is sealed: before the close a bidder's JSON never holds another bid or the reserve", async () => {
    const [s, a, b] = await Promise.all([seller(), makeUser(), makeUser()]);
    const id = await listLot(s);
    as(a);
    await bid(req("PUT", { amountDollars: 1234.56, note: "can collect Friday" }), p(id));
    as(b);
    await bid(req("PUT", { amountDollars: 9876.54 }), p(id));
    const raw = await (await getOne(req("GET"), p(id))).text();
    expect(raw).not.toContain("123456");
    expect(raw).not.toContain(a.id);
    expect(raw).not.toContain(a.name);
    expect(raw).not.toContain("can collect Friday");
    expect(raw).not.toContain("150000"); // reserve
    expect(raw).not.toContain("reserveCents");
    expect(JSON.parse(raw).myBid.amountCents).toBe(987_654);

    as(s.u);
    const sellerView = await (await getOne(req("GET"), p(id))).json();
    expect(sellerView).toMatchObject({ bidCount: 2, reserveCents: 150_000 });
    expect(sellerView.bids).toBeUndefined(); // amounts only after the close
  });

  it("a bid in the last 10 minutes moves the close by 10 minutes, at most 6 times", async () => {
    const [s, a] = await Promise.all([seller(), makeUser()]);
    const id = await listLot(s);
    await closeAt(id, 5 * 60_000);
    as(a);
    let amount = 1000;
    for (let i = 0; i < 8; i++) {
      // Keep each bid inside the last 10 minutes.
      await prisma.auction.update({ where: { id }, data: { closesAt: new Date(Date.now() + 5 * 60_000) } });
      await bid(req("PUT", { amountDollars: (amount += 10) }), p(id));
    }
    const after = await prisma.auction.findUniqueOrThrow({ where: { id } });
    expect(after.softCloseCount).toBe(6);
  });

  it("award needs the close; two awards at once make one order; a bid from another lot is 404; the order carries premium and payout", async () => {
    process.env.BUYER_PREMIUM_AUCTION_BPS = "1000";
    const [s, a, b] = await Promise.all([seller(), makeUser(), makeUser()]);
    const id = await listLot(s);
    const other = await listLot(s);
    as(a);
    await bid(req("PUT", { amountDollars: 2000 }), p(id));
    as(b);
    await bid(req("PUT", { amountDollars: 1800 }), p(id));
    await bid(req("PUT", { amountDollars: 1500 }), p(other));
    const [bidA, bidOther] = await Promise.all([
      prisma.auctionBid.findFirstOrThrow({ where: { auctionId: id, bidderId: a.id } }),
      prisma.auctionBid.findFirstOrThrow({ where: { auctionId: other, bidderId: b.id } }),
    ]);

    as(s.u);
    expect((await award(req("POST", { bidId: bidA.id }), p(id))).status).toBe(409); // still sealed
    await closeAt(id, -1000);
    const closedView = await (await getOne(req("GET"), p(id))).json();
    expect(closedView.bids.map((x: { amountCents: number }) => x.amountCents)).toEqual([200_000, 180_000]);
    expect(closedView.bids[0].bidder.company).toBeTruthy();

    expect((await award(req("POST", { bidId: bidOther.id }), p(id))).status).toBe(404);
    const results = await Promise.all([award(req("POST", { bidId: bidA.id }), p(id)), award(req("POST", { bidId: bidA.id }), p(id))]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const orders = await prisma.order.findMany({ where: { source: "AUCTION", sourceId: id }, include: { items: true, payouts: true } });
    expect(orders).toHaveLength(1);
    const o = orders[0];
    expect(o).toMatchObject({ status: "PENDING", subtotalCents: 200_000, buyerPremiumBps: 1000, buyerPremiumCents: 20_000, taxCents: 28_600, totalCents: 248_600, buyerOrgId: await ensurePersonalOrg(a.id) });
    expect(o.items).toHaveLength(1);
    expect(o.items[0]).toMatchObject({ quantity: 1, priceCents: 200_000, productId: null });
    expect(o.payouts[0]).toMatchObject({ goodsCents: 200_000, grossCents: 200_000 });
    const bids = await prisma.auctionBid.findMany({ where: { auctionId: id } });
    expect(Object.fromEntries(bids.map((x) => [x.bidderId, x.status]))).toEqual({ [a.id]: "WON", [b.id]: "LOST" });
  });

  it("linked stock is reserved at listing and comes back exactly once when the lot ends unsold or is cancelled", async () => {
    const [s, buyer] = await Promise.all([seller(), makeUser()]);
    const prod = await makeProduct(s.u.id, { organizationId: s.orgId, stock: 50 });
    const id = await listLot(s, { items: [{ description: "Tips", quantity: 30, productId: prod.id }] });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).stock).toBe(20);
    // Cannot reserve more than is left.
    as(s.u);
    expect((await create(req("POST", lot({ items: [{ description: "Tips", quantity: 21, productId: prod.id }] })))).status).toBe(400);

    as(buyer);
    await bid(req("PUT", { amountDollars: 1100 }), p(id));
    await closeAt(id, -6 * 86_400_000, -1000);
    const auth = { authorization: "Bearer test-cron" };
    expect((await cron(req("GET", undefined, auth))).status).toBe(200);
    await cron(req("GET", undefined, auth));
    expect((await prisma.auction.findUniqueOrThrow({ where: { id } })).status).toBe("UNSOLD");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).stock).toBe(50);
    expect((await prisma.auctionBid.findFirstOrThrow({ where: { auctionId: id } })).status).toBe("LOST");

    const id2 = await listLot(s, { items: [{ description: "Tips", quantity: 10, productId: prod.id }] });
    as(buyer);
    await bid(req("PUT", { amountDollars: 1100 }), p(id2));
    as(s.u);
    expect((await cancel(req("POST", {}), p(id2))).status).toBe(400); // bids need a reason
    expect((await cancel(req("POST", { reason: "Sold the lot locally" }), p(id2))).status).toBe(200);
    expect((await cancel(req("POST", { reason: "Again" }), p(id2))).status).toBe(409);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).stock).toBe(50);
  });

  it("the cron closes lots once and the DTO redacts per viewer", async () => {
    const [s, a] = await Promise.all([seller(), makeUser()]);
    const id = await listLot(s);
    as(a);
    await bid(req("PUT", { amountDollars: 1000 }), p(id));
    await closeAt(id, -1000);
    const auth = { authorization: "Bearer test-cron" };
    expect((await cron(req("GET"))).status).toBe(401);
    await cron(req("GET", undefined, auth));
    await cron(req("GET", undefined, auth));
    const row = await prisma.auction.findUniqueOrThrow({ where: { id }, include: auctionInclude });
    expect(row.status).toBe("CLOSED");
    const stranger = auctionForViewer(row, { userId: "x", orgId: "y", role: "CUSTOMER" });
    expect(stranger.bids).toBeUndefined();
    expect(stranger.bidCount).toBeUndefined();
    expect("reserveCents" in stranger).toBe(false);
    const admin = auctionForViewer(row, { userId: "x", orgId: null, role: "ADMIN" });
    expect(admin.bids).toHaveLength(1);
  });
});
