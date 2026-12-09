import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { makeOrder, makeProduct, makeUser } from "./factory";

// Phase 2 of docs/specs/organizations.md: the buyer side, approval, deletion.

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
vi.mock("next/headers", () => ({ headers: () => new Headers() }));
vi.mock("@/lib/org-emails", () => ({ sendInvitationEmail: vi.fn(async () => {}) }));
vi.mock("@/lib/admin-guard", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireAdmin: async () => (caller?.role === "ADMIN" ? caller : null),
    forbidden: () => NextResponse.json({ error: "Forbidden" }, { status: 403 }),
  };
});

const { actingOrg } = await import("@/lib/org");
const { createInvitation } = await import("@/lib/org-team");
const { pendingOrganizations } = await import("@/lib/org-approval");
const { GET: listOrders } = await import("@/app/api/orders/route");
const { GET: getOrder } = await import("@/app/api/orders/[id]/route");
const { POST: cancelOrder } = await import("@/app/api/orders/[id]/cancel/route");
const { POST: checkout } = await import("@/app/api/checkout/route");
const { GET: listRequests, POST: createRequest } = await import("@/app/api/requests/route");
const { GET: getRequest } = await import("@/app/api/requests/[id]/route");
const { POST: cancelRequest } = await import("@/app/api/requests/[id]/cancel/route");
const { PUT: putQuote } = await import("@/app/api/requests/[id]/quote/route");
const { POST: award } = await import("@/app/api/requests/[id]/award/route");
const { POST: createProduct } = await import("@/app/api/products/route");
const { PATCH: patchProduct } = await import("@/app/api/products/[id]/route");
const { POST: decideOrg } = await import("@/app/api/admin/organizations/[id]/route");
const { POST: accept } = await import("@/app/api/org/invitations/accept/route");
const { DELETE: deleteAccount } = await import("@/app/api/account/route");

type U = Awaited<ReturnType<typeof makeUser>>;
const DAY = 86_400_000;
const as = (u: U | null) => {
  caller = u;
};
const json = (method: string, body?: unknown) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ship = { name: "Buyer Co", address: "1 Steel Rd", city: "Hamilton", region: "ON", country: "CA" };

async function supplier(approved = true) {
  const u = await makeUser("SUPPLIER");
  await prisma.supplierProfile.create({ data: { userId: u.id, businessName: `${u.name} Supply`, approved } });
  return u;
}

async function join(owner: U, who: U, role: "ADMIN" | "MEMBER" = "MEMBER", scopes: ("BUY" | "SELL" | "FINANCE")[] = ["BUY"]) {
  const org = await actingOrg(owner);
  const { token } = await createInvitation(org, { email: who.email, role, scopes });
  as(who);
  expect((await accept(json("POST", { token }))).status).toBe(200);
  const m = await prisma.membership.findUniqueOrThrow({ where: { organizationId_userId: { organizationId: org.orgId, userId: who.id } } });
  return { membershipId: m.id, orgId: org.orgId };
}

async function postRequest(buyer: U) {
  as(buyer);
  const res = await createRequest(
    json("POST", {
      title: "Contact tips",
      shipCity: "Hamilton",
      shipRegion: "ON",
      closesAt: new Date(Date.now() + 3 * DAY).toISOString(),
      items: [{ description: "Contact tip 0.035", quantity: 50 }],
    })
  );
  return res;
}

async function fillCart(u: U, productId: string) {
  const cart = await prisma.cart.upsert({ where: { userId: u.id }, create: { userId: u.id }, update: {} });
  await prisma.cartItem.create({ data: { cartId: cart.id, productId, quantity: 1 } });
}

beforeAll(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  delete process.env.BUYER_APPROVAL_SINCE;
});

describe("a buying team shares orders", () => {
  it("lets a colleague with BUY see and cancel the company's orders; others get 403 or 404", async () => {
    const owner = await makeUser();
    const s = await supplier();
    const order = await makeOrder(owner.id, [{ supplierId: s.id, priceCents: 2_000, quantity: 1 }]);
    const buyerColleague = await makeUser();
    const { orgId } = await join(owner, buyerColleague, "MEMBER", ["BUY"]);
    const sellerOnly = await makeUser();
    await join(owner, sellerOnly, "MEMBER", ["SELL"]);
    const outsider = await makeUser();

    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).buyerOrgId).toBe(orgId);

    as(buyerColleague);
    const list = await (await listOrders()).json();
    expect(list.map((o: { id: string }) => o.id)).toContain(order.id);
    expect((await getOrder(json("GET"), ctx(order.id))).status).toBe(200);

    as(sellerOnly);
    expect((await listOrders()).status).toBe(403);
    expect((await getOrder(json("GET"), ctx(order.id))).status).toBe(404);

    as(outsider);
    expect((await getOrder(json("GET"), ctx(order.id))).status).toBe(404);
    expect((await cancelOrder(json("POST"), ctx(order.id))).status).toBe(404);

    as(buyerColleague);
    expect((await cancelOrder(json("POST"), ctx(order.id))).status).toBe(200);
  });

  it("shares requests: a colleague sees them as the buyer, awards, and the order belongs to the company", async () => {
    const owner = await makeUser();
    const colleague = await makeUser();
    const { orgId } = await join(owner, colleague);
    const s = await supplier();

    const { id } = await (await postRequest(owner)).json();
    as(colleague);
    const mine = await (await listRequests(new Request("http://test/api/requests?mine=1"))).json();
    expect(mine.requests.map((r: { id: string }) => r.id)).toContain(id);
    const view = await (await getRequest(json("GET"), ctx(id))).json();
    expect(view.viewer.isBuyer).toBe(true);

    const item = await prisma.requestItem.findFirstOrThrow({ where: { requestId: id } });
    as(s);
    const quoted = await putQuote(
      json("PUT", {
        shippingCents: 500,
        leadTimeDays: 2,
        validUntil: new Date(Date.now() + 30 * DAY).toISOString(),
        lines: [{ requestItemId: item.id, quantity: 50, unitPriceCents: 90 }],
      }),
      ctx(id)
    );
    expect(quoted.status).toBe(200);
    const quote = await prisma.quote.findFirstOrThrow({ where: { requestId: id } });

    as(colleague);
    const won = await award(json("POST", { quoteId: quote.id, ship }), ctx(id));
    expect(won.status).toBe(200);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: (await won.json()).orderId } });
    expect(order.buyerOrgId).toBe(orgId);
  });

  it("keeps requests from members without BUY and from outsiders", async () => {
    const owner = await makeUser();
    const sellerOnly = await makeUser();
    await join(owner, sellerOnly, "MEMBER", ["SELL"]);
    const { id } = await (await postRequest(owner)).json();

    as(sellerOnly);
    expect((await listRequests(new Request("http://test/api/requests?mine=1"))).status).toBe(403);
    expect((await cancelRequest(json("POST"), ctx(id))).status).toBe(404);
    expect((await postRequest(sellerOnly)).status).toBe(403);

    as(await makeUser());
    expect((await cancelRequest(json("POST"), ctx(id))).status).toBe(404);
  });
});

describe("approval to buy", () => {
  it("is off until BUYER_APPROVAL_SINCE is set", async () => {
    const u = await makeUser();
    expect((await actingOrg(u)).buyerApproved).toBe(true);
  });

  it("grandfathers older accounts and holds new ones until an admin approves", async () => {
    process.env.BUYER_APPROVAL_SINCE = new Date(Date.now() - DAY).toISOString();
    const old = await prisma.user.create({
      data: { email: `old-${Date.now()}@test.local`, passwordHash: "x", name: "Old Buyer", role: "CUSTOMER", createdAt: new Date(Date.now() - 30 * DAY) },
    });
    expect((await actingOrg(old)).buyerApproved).toBe(true);

    const fresh = await makeUser();
    const s = await supplier();
    const product = await makeProduct(s.id);
    await fillCart(fresh, product.id);
    as(fresh);
    const refused = await checkout(json("POST", ship));
    expect(refused.status).toBe(403);
    expect((await refused.json()).error).toContain("awaiting approval");
    expect((await postRequest(fresh)).status).toBe(403);

    const org = await actingOrg(fresh);
    expect((await pendingOrganizations()).map((o) => o.id)).toContain(org.orgId);

    as(await makeUser("ADMIN"));
    expect((await decideOrg(json("POST", { action: "approveBuy" }), ctx(org.orgId))).status).toBe(200);

    as(fresh);
    expect((await checkout(json("POST", ship))).status).toBe(200);
    expect((await pendingOrganizations()).map((o) => o.id)).not.toContain(org.orgId);
  });
});

describe("approval to sell", () => {
  it("saves an unapproved supplier's products as drafts until it is approved", async () => {
    const s = await supplier(false);
    const category = await prisma.productCategory.upsert({ where: { slug: "test" }, create: { slug: "test", name: "Test" }, update: {} });
    as(s);
    const created = await createProduct(
      json("POST", { name: "Flux core wire", slug: `fcw-${Date.now()}`, categoryId: category.id, priceCents: 4_500, stock: 5 })
    );
    expect(created.status).toBe(200);
    const body = await created.json();
    expect(body.status).toBe("DRAFT");
    expect(body.notice).toContain("awaiting approval");
    expect((await patchProduct(json("PATCH", { status: "ACTIVE" }), ctx(body.id))).status).toBe(403);

    const org = await actingOrg(s);
    as(await makeUser("ADMIN"));
    expect((await decideOrg(json("POST", { action: "approveSell" }), ctx(org.orgId))).status).toBe(200);
    expect((await prisma.supplierProfile.findUniqueOrThrow({ where: { userId: s.id } })).approved).toBe(true);

    as(s);
    expect((await patchProduct(json("PATCH", { status: "ACTIVE" }), ctx(body.id))).status).toBe(200);
  });
});

describe("the admin queue", () => {
  it("is for platform admins, and a refusal needs a reason", async () => {
    const s = await supplier(false);
    const org = await actingOrg(s);

    as(s);
    expect((await decideOrg(json("POST", { action: "approveSell" }), ctx(org.orgId))).status).toBe(403);

    as(await makeUser("ADMIN"));
    expect((await decideOrg(json("POST", { action: "refuse" }), ctx(org.orgId))).status).toBe(400);
    expect((await decideOrg(json("POST", { action: "refuse", note: "We could not verify the business." }), ctx(org.orgId))).status).toBe(200);
    const row = await prisma.organization.findUniqueOrThrow({ where: { id: org.orgId } });
    expect(row.refusedAt).not.toBeNull();
    expect(row.approvalNote).toContain("verify");
    expect((await pendingOrganizations()).map((o) => o.id)).not.toContain(org.orgId);
    expect((await decideOrg(json("POST", { action: "approveSell" }), ctx("nope"))).status).toBe(404);
  });
});

describe("deleting an account", () => {
  const withPassword = async (u: U) => {
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash("pw-123456", 4) } });
    return u;
  };

  it("takes a member out of the company without taking the company's products down", async () => {
    const owner = await supplier();
    const colleague = await withPassword(await makeUser());
    const { orgId } = await join(owner, colleague, "MEMBER", ["SELL"]);
    const listed = await prisma.product.create({
      data: { supplierId: colleague.id, organizationId: orgId, categoryId: (await makeProduct(owner.id)).categoryId, slug: `c-${Date.now()}`, name: "Listed by colleague", priceCents: 100, stock: 1 },
    });

    as(colleague);
    expect((await deleteAccount(json("DELETE", { password: "pw-123456" }))).status).toBe(200);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: listed.id } })).status).toBe("ACTIVE");
    expect(await prisma.membership.count({ where: { organizationId: orgId, userId: colleague.id } })).toBe(0);
  });

  it("refuses the last owner of a company with other members, and closes a solo account", async () => {
    const owner = await withPassword(await supplier());
    const product = await makeProduct(owner.id);
    const { membershipId } = await join(owner, await makeUser());

    as(owner);
    const blocked = await deleteAccount(json("DELETE", { password: "pw-123456" }));
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error).toContain("only owner");

    await prisma.membership.delete({ where: { id: membershipId } });
    expect((await deleteAccount(json("DELETE", { password: "pw-123456" }))).status).toBe(200);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).status).toBe("ARCHIVED");
    const org = await prisma.organization.findUniqueOrThrow({ where: { personalUserId: owner.id } });
    expect(org).toMatchObject({ name: "Closed account", buyerApprovedAt: null, supplierApprovedAt: null });
  });
});
