import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeOrder, makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
vi.mock("next/headers", () => ({ headers: () => new Headers() }));
vi.mock("@/lib/org-emails", () => ({ sendInvitationEmail: vi.fn(async () => {}) }));
// The admin routes check the session themselves; the caller here is always an admin.
vi.mock("@/lib/admin-guard", async (orig) => ({
  ...(await orig<typeof import("@/lib/admin-guard")>()),
  requireAdmin: async () => (caller?.role === "ADMIN" ? caller : null),
}));

const { actingOrg } = await import("@/lib/org");
const { createInvitation } = await import("@/lib/org-team");
const { defaultShipFor } = await import("@/lib/org-addresses");
const { POST: accept } = await import("@/app/api/org/invitations/accept/route");
const addresses = await import("@/app/api/org/addresses/route");
const address = await import("@/app/api/org/addresses/[id]/route");
const { PATCH: patchOrg, GET: getOrg } = await import("@/app/api/org/route");
const { POST: issueInvoice } = await import("@/app/api/admin/orders/[id]/invoices/route");

type U = Awaited<ReturnType<typeof makeUser>>;
const as = (u: U) => (caller = { id: u.id, role: u.role, email: u.email, name: u.name });
const json = (method: string, body?: unknown) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const plant = { label: "Hamilton plant", name: "Sam Lee", address: "1 Steel Rd", city: "Hamilton", region: "ON", postal: "L8L 1A1", country: "ca" };

async function add(body: Record<string, unknown>) {
  const res = await addresses.POST(json("POST", body));
  expect(res.status).toBe(201);
  return (await res.json()).id as string;
}

describe("company settings (organizations phase 3)", () => {
  it("keeps one default address, hands it over on delete, and starts checkout from it", async () => {
    const owner = await makeUser();
    as(owner);
    const org = await actingOrg(owner);
    const a = await add(plant);
    const b = await add({ ...plant, label: "Head office", address: "9 Bay St", city: "Toronto", isDefault: true });

    const list = (await (await addresses.GET()).json()).addresses as Array<{ id: string; isDefault: boolean; country: string }>;
    expect(list.map((x) => [x.id, x.isDefault])).toEqual([[b, true], [a, false]]);
    expect(list[0].country).toBe("CA");
    expect((await defaultShipFor(prisma, org.orgId)).city).toBe("Toronto");

    expect((await address.DELETE(json("DELETE"), ctx(b))).status).toBe(200);
    expect((await prisma.orgAddress.findUniqueOrThrow({ where: { id: a } })).isDefault).toBe(true);
  });

  it("lets only managers and buyers edit addresses, and never another company's", async () => {
    const owner = await makeUser();
    const seller = await makeUser();
    as(owner);
    const org = await actingOrg(owner);
    const id = await add(plant);
    const { token } = await createInvitation(org, { email: seller.email, role: "MEMBER", scopes: ["SELL"] });
    as(seller);
    expect((await accept(json("POST", { token }))).status).toBe(200);
    expect((await addresses.POST(json("POST", plant))).status).toBe(403);
    expect((await address.PATCH(json("PATCH", { city: "Oakville" }), ctx(id))).status).toBe(403);

    const stranger = await makeUser();
    as(stranger);
    expect((await address.PATCH(json("PATCH", { city: "Oakville" }), ctx(id))).status).toBe(404);
    expect((await address.DELETE(json("DELETE"), ctx(id))).status).toBe(404);
  });

  it("copies the buyer's billing identity onto an invoice, which keeps it after the company changes", async () => {
    const buyer = await makeUser();
    as(buyer);
    const org = await actingOrg(buyer);
    expect((await patchOrg(json("PATCH", { legalName: "Steelworks Ltd.", taxNumber: "123456789RT0001", country: "CA", defaultCurrency: "USD" }))).status).toBe(200);
    expect((await (await getOrg()).json()).defaultCurrency).toBe("USD");
    await add({ ...plant, isBilling: true });
    const order = await makeOrder(buyer.id, []);
    await prisma.order.update({ where: { id: order.id }, data: { buyerOrgId: org.orgId } });

    const admin = await makeUser("ADMIN");
    as(admin);
    const res = await issueInvoice(json("POST", { dueDays: 30, notes: "" }), ctx(order.id));
    expect(res.status).toBe(200);
    const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: (await res.json()).id } });
    expect(inv).toMatchObject({ billName: "Steelworks Ltd.", billTaxNumber: "123456789RT0001", billCountry: "CA" });
    expect(inv.billAddress).toContain("1 Steel Rd");

    await prisma.organization.update({ where: { id: org.orgId }, data: { legalName: "Renamed Inc." } });
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).billName).toBe("Steelworks Ltd.");
  });
});
