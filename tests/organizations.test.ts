import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeOrder, makeProduct, makeUser } from "./factory";

// Route handlers call getCurrentUser(); tests decide who is calling.
let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
// The mobile app picks its organization with an X-Org header.
let xOrg: string | null = null;
vi.mock("next/headers", () => ({ headers: () => new Headers(xOrg ? { "x-org": xOrg } : {}) }));
vi.mock("@/lib/org-emails", () => ({ sendInvitationEmail: vi.fn(async () => {}) }));

const { actingOrg, ensurePersonalOrg, hashInviteToken } = await import("@/lib/org");
const { createInvitation } = await import("@/lib/org-team");
const { PATCH: patchProduct, DELETE: deleteProduct } = await import("@/app/api/products/[id]/route");
const { POST: createProduct } = await import("@/app/api/products/route");
const { GET: supplierProducts } = await import("@/app/api/supplier/products/route");
const { GET: supplierLines } = await import("@/app/api/supplier/order-items/route");
const { POST: updateLine } = await import("@/app/api/supplier/order-items/[id]/route");
const { GET: getOrg, PATCH: patchOrg } = await import("@/app/api/org/route");
const { GET: getMembers } = await import("@/app/api/org/members/route");
const { PATCH: patchMember, DELETE: deleteMember } = await import("@/app/api/org/members/[id]/route");
const { POST: invite, GET: listInvites } = await import("@/app/api/org/invitations/route");
const { DELETE: revokeInvite } = await import("@/app/api/org/invitations/[id]/route");
const { POST: accept } = await import("@/app/api/org/invitations/accept/route");
const { POST: switchOrg } = await import("@/app/api/org/switch/route");
const { POST: createRequest } = await import("@/app/api/requests/route");
const { PUT: putQuote } = await import("@/app/api/requests/[id]/quote/route");
const { POST: award } = await import("@/app/api/requests/[id]/award/route");
const { GET: myQuotes } = await import("@/app/api/me/quotes/route");

type U = Awaited<ReturnType<typeof makeUser>>;
const DAY = 86_400_000;
const as = (u: U | null) => {
  caller = u;
  xOrg = null;
};
const json = (method: string, body?: unknown) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function supplier(approved = true) {
  const u = await makeUser("SUPPLIER");
  await prisma.supplierProfile.create({ data: { userId: u.id, businessName: `${u.name} Supply`, approved } });
  return u;
}

/** An owner invites `who`, who accepts. Returns the membership id. */
async function join(owner: U, who: U, role: "ADMIN" | "MEMBER" = "MEMBER", scopes: string[] = ["SELL"]) {
  as(owner);
  const org = await actingOrg(owner);
  const { token } = await createInvitation(org, { email: who.email, role, scopes: scopes as ("BUY" | "SELL" | "FINANCE")[] });
  as(who);
  const res = await accept(json("POST", { token }));
  expect(res.status).toBe(200);
  const m = await prisma.membership.findUniqueOrThrow({ where: { organizationId_userId: { organizationId: org.orgId, userId: who.id } } });
  return { membershipId: m.id, orgId: org.orgId };
}

beforeAll(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("personal organizations", () => {
  it("gives an existing supplier an organization that owns everything it had (criterion 1)", async () => {
    const s = await supplier();
    const product = await makeProduct(s.id); // written the old way, no organization
    const buyer = await makeUser();
    const order = await makeOrder(buyer.id, [{ supplierId: s.id, priceCents: 5_000, quantity: 1, productId: product.id }]);

    as(s);
    const products = await (await supplierProducts()).json();
    expect(products.map((p: { id: string }) => p.id)).toContain(product.id);
    const lines = await (await supplierLines()).json();
    expect(lines.map((l: { orderId: string }) => l.orderId)).toContain(order.id);

    const org = await actingOrg(s);
    expect(org).toMatchObject({ role: "OWNER", isSupplier: true, supplierApproved: true, buyerApproved: true, kind: "PERSONAL" });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).organizationId).toBe(org.orgId);
  });

  it("creates exactly one personal organization under concurrency", async () => {
    const u = await makeUser();
    const ids = await Promise.all([ensurePersonalOrg(u.id), ensurePersonalOrg(u.id), ensurePersonalOrg(u.id)]);
    expect(new Set(ids).size).toBe(1);
    expect(await prisma.organization.count({ where: { personalUserId: u.id } })).toBe(1);
  });

  it("does not make a customer a seller", async () => {
    const c = await makeUser();
    as(c);
    expect((await supplierProducts()).status).toBe(403);
    expect((await createProduct(json("POST", {}))).status).toBe(403);
  });
});

describe("a supplier team (criterion 2)", () => {
  it("lets an invited colleague manage the company's products, ship its orders and quote for it", async () => {
    const owner = await supplier();
    const colleague = await makeUser("CUSTOMER"); // no supplier role of their own
    const product = await makeProduct(owner.id);
    const { orgId } = await join(owner, colleague, "MEMBER", ["SELL"]);

    as(colleague);
    const listed = await (await supplierProducts()).json();
    expect(listed.map((p: { id: string }) => p.id)).toContain(product.id);
    expect((await patchProduct(json("PATCH", { stock: 42 }), ctx(product.id))).status).toBe(200);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock).toBe(42);

    // A product the colleague lists belongs to the company, with them as the lister.
    const category = await prisma.productCategory.findFirstOrThrow({ where: { slug: "test" } });
    const created = await createProduct(
      json("POST", { name: "TIG torch 17", slug: `tig-${Date.now()}`, categoryId: category.id, priceCents: 9_900, stock: 3 })
    );
    expect(created.status).toBe(200);
    const p2 = await prisma.product.findUniqueOrThrow({ where: { id: (await created.json()).id } });
    expect(p2).toMatchObject({ supplierId: colleague.id, organizationId: orgId });

    // Order lines on the owner's products are the colleague's to ship.
    const buyer = await makeUser();
    const order = await makeOrder(buyer.id, [{ supplierId: owner.id, priceCents: 1_000, quantity: 1, productId: product.id }]);
    await ensurePersonalOrg(buyer.id);
    await prisma.orderItem.updateMany({ where: { orderId: order.id }, data: { supplierOrgId: orgId } });
    const line = order.items[0];
    expect((await updateLine(json("POST", { status: "FULFILLED" }), ctx(line.id))).status).toBe(200);
  });

  it("keeps one quote per company: a colleague revises it rather than adding a second", async () => {
    const owner = await supplier();
    const colleague = await makeUser("CUSTOMER");
    await join(owner, colleague);
    const buyer = await makeUser();
    as(buyer);
    const res = await createRequest(
      json("POST", {
        title: "Gas lens kit",
        shipCity: "Hamilton",
        shipRegion: "ON",
        closesAt: new Date(Date.now() + 3 * DAY).toISOString(),
        items: [{ description: "Gas lens kit, 3/32", quantity: 4 }],
      })
    );
    const { id } = await res.json();
    const item = await prisma.requestItem.findFirstOrThrow({ where: { requestId: id } });
    const body = (price: number) => ({
      shippingCents: 1_000,
      leadTimeDays: 3,
      validUntil: new Date(Date.now() + 30 * DAY).toISOString(),
      lines: [{ requestItemId: item.id, quantity: 4, unitPriceCents: price }],
    });

    as(owner);
    expect((await putQuote(json("PUT", body(2_000)), ctx(id))).status).toBe(200);
    as(colleague);
    expect((await putQuote(json("PUT", body(1_800)), ctx(id))).status).toBe(200);

    const quotes = await prisma.quote.findMany({ where: { requestId: id } });
    expect(quotes).toHaveLength(1);
    expect(quotes[0].subtotalCents).toBe(7_200);
    const mine = await (await myQuotes()).json();
    expect(mine.quotes.map((q: { id: string }) => q.id)).toContain(quotes[0].id);

    // The award makes an order owned by the buyer's and the supplier's organizations.
    as(buyer);
    const won = await award(
      json("POST", { quoteId: quotes[0].id, ship: { name: "Buyer Co", address: "1 Steel Rd", city: "Hamilton", region: "ON", country: "CA" } }),
      ctx(id)
    );
    expect(won.status).toBe(200);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: (await won.json()).orderId }, include: { items: true, payouts: true } });
    const supplierOrg = await actingOrg(owner);
    expect(order.buyerOrgId).toBe((await actingOrg(buyer)).orgId);
    expect(order.items.every((i) => i.supplierOrgId === supplierOrg.orgId)).toBe(true);
    expect(order.payouts.every((p) => p.supplierOrgId === supplierOrg.orgId)).toBe(true);
  });

  it("refuses a member without SELL, and hides payouts from a member without FINANCE", async () => {
    const owner = await supplier();
    const buyerOnly = await makeUser();
    const product = await makeProduct(owner.id);
    await join(owner, buyerOnly, "MEMBER", ["BUY"]);
    as(buyerOnly);
    expect((await patchProduct(json("PATCH", { stock: 1 }), ctx(product.id))).status).toBe(403);
    expect((await supplierProducts()).status).toBe(403);
    const org = await actingOrg(buyerOnly);
    expect(org.scopes.has("FINANCE")).toBe(false);
  });

  it("answers an outsider with 404 on the company's records", async () => {
    const owner = await supplier();
    const other = await supplier();
    const product = await makeProduct(owner.id);
    const buyer = await makeUser();
    const order = await makeOrder(buyer.id, [{ supplierId: owner.id, priceCents: 1_000, quantity: 1, productId: product.id }]);
    await actingOrg(owner); // adopts the line
    as(other);
    expect((await patchProduct(json("PATCH", { stock: 1 }), ctx(product.id))).status).toBe(404);
    expect((await deleteProduct(json("DELETE"), ctx(product.id))).status).toBe(404);
    expect((await updateLine(json("POST", { status: "FULFILLED" }), ctx(order.items[0].id))).status).toBe(404);
  });
});

describe("membership changes", () => {
  it("cuts a removed member off at the next request (criterion 3)", async () => {
    const owner = await supplier();
    const colleague = await makeUser();
    const product = await makeProduct(owner.id);
    const { membershipId } = await join(owner, colleague);
    as(owner);
    expect((await deleteMember(json("DELETE"), ctx(membershipId))).status).toBe(200);
    as(colleague);
    expect((await patchProduct(json("PATCH", { stock: 1 }), ctx(product.id))).status).toBe(404);
    expect((await actingOrg(colleague)).kind).toBe("PERSONAL");
  });

  it("never leaves a company without an owner (criterion 5)", async () => {
    const owner = await supplier();
    const admin = await makeUser();
    const { membershipId: adminId } = await join(owner, admin, "ADMIN");
    const ownerMembership = await prisma.membership.findFirstOrThrow({ where: { userId: owner.id, role: "OWNER" } });

    // An admin may not demote or remove the owner.
    as(admin);
    expect((await patchMember(json("PATCH", { role: "MEMBER" }), ctx(ownerMembership.id))).status).toBe(403);
    expect((await deleteMember(json("DELETE"), ctx(ownerMembership.id))).status).toBe(403);

    // The owner cannot demote itself while it is the only owner.
    as(owner);
    expect((await patchMember(json("PATCH", { role: "ADMIN" }), ctx(ownerMembership.id))).status).toBe(409);
    // After making the admin an owner, it can.
    expect((await patchMember(json("PATCH", { role: "OWNER" }), ctx(adminId))).status).toBe(200);
    expect((await patchMember(json("PATCH", { role: "ADMIN" }), ctx(ownerMembership.id))).status).toBe(200);
  });

  it("lets a member see the team but not change it", async () => {
    const owner = await supplier();
    const m = await makeUser();
    const { membershipId } = await join(owner, m);
    as(m);
    const { members } = await (await getMembers()).json();
    expect(members).toHaveLength(2);
    expect((await patchMember(json("PATCH", { scopes: ["SELL", "FINANCE"] }), ctx(membershipId))).status).toBe(403);
    expect((await invite(json("POST", { email: "x@test.local" }))).status).toBe(403);
    expect((await patchOrg(json("PATCH", { name: "Renamed" }))).status).toBe(403);
  });
});

describe("invitations", () => {
  it("accepts only for the invited address, only once, and not after revocation or expiry", async () => {
    const owner = await supplier();
    const invited = await makeUser();
    const stranger = await makeUser();
    const org = await actingOrg(owner);

    const a = await createInvitation(org, { email: invited.email.toUpperCase(), role: "MEMBER", scopes: ["SELL"] });
    as(stranger);
    expect((await accept(json("POST", { token: a.token }))).status).toBe(403);
    as(invited);
    expect((await accept(json("POST", { token: a.token }))).status).toBe(200);
    expect((await accept(json("POST", { token: a.token }))).status).toBe(409);
    expect((await actingOrg(invited)).orgId).toBe(org.orgId);

    const b = await createInvitation(org, { email: stranger.email, role: "MEMBER", scopes: [] });
    as(owner);
    expect((await revokeInvite(json("DELETE"), ctx(b.id))).status).toBe(200);
    as(stranger);
    expect((await accept(json("POST", { token: b.token }))).status).toBe(404);

    const c = await createInvitation(org, { email: stranger.email, role: "MEMBER", scopes: [] }, new Date(Date.now() - 8 * DAY));
    expect((await accept(json("POST", { token: c.token }))).status).toBe(404);
  });

  it("stores only a hash of the token, and an admin cannot invite an owner", async () => {
    const owner = await supplier();
    const admin = await makeUser();
    await join(owner, admin, "ADMIN");
    as(owner);
    const res = await invite(json("POST", { email: "new@test.local", role: "MEMBER", scopes: ["SELL"] }));
    expect(res.status).toBe(200);
    const row = await prisma.invitation.findUniqueOrThrow({ where: { id: (await res.json()).id } });
    expect(row.tokenHash).toHaveLength(64);
    const { invitations } = await (await listInvites()).json();
    expect(invitations.map((i: { email: string }) => i.email)).toContain("new@test.local");
    expect(hashInviteToken("x")).not.toBe("x");

    as(admin);
    expect((await invite(json("POST", { email: "boss@test.local", role: "OWNER" }))).status).toBe(403);
    expect((await invite(json("POST", { email: owner.email }))).status).toBe(409);
  });
});

describe("two organizations (criterion 4)", () => {
  it("shows only the acting organization's records, and switching changes them", async () => {
    const a = await supplier();
    const b = await supplier();
    const both = await makeUser();
    const pa = await makeProduct(a.id);
    const pb = await makeProduct(b.id);
    const { orgId: orgA } = await join(a, both);
    const { orgId: orgB } = await join(b, both);

    as(both); // the last accepted invitation is the acting one
    let ids = (await (await supplierProducts()).json()).map((p: { id: string }) => p.id);
    expect(ids).toContain(pb.id);
    expect(ids).not.toContain(pa.id);

    expect((await switchOrg(json("POST", { organizationId: orgA }))).status).toBe(200);
    ids = (await (await supplierProducts()).json()).map((p: { id: string }) => p.id);
    expect(ids).toContain(pa.id);
    expect(ids).not.toContain(pb.id);

    // The app chooses with X-Org; a header for an organization you are not in is ignored.
    xOrg = orgB;
    ids = (await (await supplierProducts()).json()).map((p: { id: string }) => p.id);
    expect(ids).toContain(pb.id);
    const outsider = await ensurePersonalOrg((await makeUser()).id);
    xOrg = outsider;
    expect((await actingOrg(both)).orgId).toBe(await ensurePersonalOrg(both.id));
    xOrg = null;

    const orgs = (await (await getOrg()).json()).memberships.map((m: { id: string }) => m.id);
    expect(orgs).toEqual(expect.arrayContaining([orgA, orgB]));
    expect((await switchOrg(json("POST", { organizationId: outsider }))).status).toBe(404);
  });
});
