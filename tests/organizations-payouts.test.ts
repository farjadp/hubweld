import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createPayouts, syncPayouts } from "@/lib/payouts";
import { ensurePersonalOrg } from "@/lib/org";
import { makeOrder, makeUser } from "./factory";

/** A selling company with the given members; the first is the sales contact unless one is named. */
async function company(members: Array<Awaited<ReturnType<typeof makeUser>>>, salesContact = members[0]) {
  const now = new Date();
  return prisma.organization.create({
    data: {
      name: `Co ${members[0].id.slice(-5)}`,
      slug: `co-${members[0].id}`,
      kind: "COMPANY",
      isSupplier: true,
      supplierApprovedAt: now,
      buyerApprovedAt: now,
      salesContactUserId: salesContact.id,
      memberships: { create: members.map((m, i) => ({ userId: m.id, role: i === 0 ? "OWNER" : "MEMBER", scopes: "SELL,FINANCE" })) },
    },
  });
}

describe("payouts per organization (migration B)", () => {
  it("pays a company once per order, however many of its members sold on it", async () => {
    const [a, b, buyer, solo] = await Promise.all([makeUser("SUPPLIER"), makeUser("SUPPLIER"), makeUser(), makeUser("SUPPLIER")]);
    const co = await company([a, b], b);
    const order = await makeOrder(buyer.id, [
      { supplierId: a.id, supplierOrgId: co.id, priceCents: 1_000, quantity: 2 },
      { supplierId: b.id, supplierOrgId: co.id, priceCents: 3_000, quantity: 1 },
      { supplierId: solo.id, priceCents: 7_000, quantity: 1 },
    ]);
    await prisma.$transaction((tx) => createPayouts(tx, order.id, { [co.id]: 500 }));

    const rows = await prisma.supplierPayout.findMany({ where: { orderId: order.id } });
    expect(rows).toHaveLength(2);
    const coRow = rows.find((r) => r.supplierOrgId === co.id)!;
    expect(coRow.goodsCents).toBe(5_000);
    expect(coRow.freightCents).toBe(500);
    expect(coRow.grossCents).toBe(5_500);
    // The sales contact sold on the order, so the payout is in their name.
    expect(coRow.supplierId).toBe(b.id);
    const soloRow = rows.find((r) => r.supplierOrgId !== co.id)!;
    expect(soloRow.supplierOrgId).toBe(await ensurePersonalOrg(solo.id));
    expect(soloRow.goodsCents).toBe(7_000);
  });

  it("names the first lister when the sales contact did not sell on the order", async () => {
    const [contact, seller, buyer] = await Promise.all([makeUser("SUPPLIER"), makeUser("SUPPLIER"), makeUser()]);
    const co = await company([contact, seller], contact);
    const order = await makeOrder(buyer.id, [{ supplierId: seller.id, supplierOrgId: co.id, priceCents: 2_000, quantity: 1 }]);
    await prisma.$transaction((tx) => createPayouts(tx, order.id));
    const [row] = await prisma.supplierPayout.findMany({ where: { orderId: order.id } });
    expect(row.supplierId).toBe(seller.id);
  });

  it("recomputes from every line of the company when one member's line is cancelled", async () => {
    const [a, b, buyer] = await Promise.all([makeUser("SUPPLIER"), makeUser("SUPPLIER"), makeUser()]);
    const co = await company([a, b]);
    const order = await makeOrder(buyer.id, [
      { supplierId: a.id, supplierOrgId: co.id, priceCents: 1_000, quantity: 1 },
      { supplierId: b.id, supplierOrgId: co.id, priceCents: 4_000, quantity: 1 },
    ]);
    await prisma.$transaction((tx) => createPayouts(tx, order.id));
    const lineA = order.items.find((i) => i.supplierId === a.id)!;
    await prisma.orderItem.update({ where: { id: lineA.id }, data: { status: "CANCELLED" } });
    await prisma.$transaction((tx) => syncPayouts(tx, order.id));

    const [row] = await prisma.supplierPayout.findMany({ where: { orderId: order.id } });
    expect(row.goodsCents).toBe(4_000);
    expect(row.status).not.toBe("CANCELLED");
  });

  it("refuses a second payout row for the same company on one order", async () => {
    const [a, b, buyer] = await Promise.all([makeUser("SUPPLIER"), makeUser("SUPPLIER"), makeUser()]);
    const co = await company([a, b]);
    const order = await makeOrder(buyer.id, [{ supplierId: a.id, supplierOrgId: co.id, priceCents: 1_000, quantity: 1 }]);
    await prisma.$transaction((tx) => createPayouts(tx, order.id));
    const base = { orderId: order.id, supplierOrgId: co.id, goodsCents: 1, grossCents: 1, netCents: 1 };
    await expect(prisma.supplierPayout.create({ data: { ...base, supplierId: b.id } })).rejects.toThrow();
  });
});
