import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createPayouts, payoutStatusFor, syncPayouts, PAYOUT_HOLD_DAYS } from "@/lib/payouts";
import { settleInvoice } from "@/lib/invoices";
import { makeOrder, makeUser } from "./factory";

const DAY = 86_400_000;
const shipped = (daysAgo: number, now = new Date()) => ({ status: "FULFILLED", fulfilledAt: new Date(now.getTime() - daysAgo * DAY) });

describe("payoutStatusFor", () => {
  const now = new Date();
  const base = { current: "ON_HOLD", orderStatus: "PAID", invoicePaid: true, now };

  it("holds until the invoice is paid, even after receipt", () => {
    expect(payoutStatusFor({ ...base, invoicePaid: false, orderStatus: "COMPLETED", lines: [shipped(30)] })).toBe("ON_HOLD");
  });

  it("holds while a line has not shipped", () => {
    expect(payoutStatusFor({ ...base, lines: [shipped(30), { status: "PENDING", fulfilledAt: null }] })).toBe("ON_HOLD");
  });

  it("is due once paid and the buyer confirmed receipt", () => {
    expect(payoutStatusFor({ ...base, orderStatus: "COMPLETED", lines: [shipped(0)] })).toBe("DUE");
  });

  it(`is due once paid and ${PAYOUT_HOLD_DAYS} days after the last line shipped`, () => {
    expect(payoutStatusFor({ ...base, orderStatus: "SHIPPED", lines: [shipped(PAYOUT_HOLD_DAYS - 1, now)] })).toBe("ON_HOLD");
    expect(payoutStatusFor({ ...base, orderStatus: "SHIPPED", lines: [shipped(PAYOUT_HOLD_DAYS, now)] })).toBe("DUE");
  });

  it("is cancelled with the order or when every line is cancelled", () => {
    expect(payoutStatusFor({ ...base, orderStatus: "CANCELLED", lines: [shipped(30)] })).toBe("CANCELLED");
    expect(payoutStatusFor({ ...base, lines: [{ status: "CANCELLED", fulfilledAt: null }] })).toBe("CANCELLED");
  });

  it("never leaves PAID", () => {
    expect(payoutStatusFor({ ...base, current: "PAID", orderStatus: "CANCELLED", lines: [] })).toBe("PAID");
  });
});

async function payInFull(orderId: string, amountCents: number) {
  const admin = await makeUser("ADMIN");
  const invoice = await prisma.invoice.create({ data: { number: `INV-T-${orderId}`, orderId, amountCents } });
  await prisma.payment.create({
    data: { invoiceId: invoice.id, method: "BANK_TRANSFER", amountCents, paidAt: new Date(), recordedById: admin.id },
  });
  await prisma.$transaction((tx) => settleInvoice(tx, invoice.id));
}

describe("payout ledger", () => {
  it("creates one ON_HOLD row per supplier with the right gross", async () => {
    const [buyer, s1, s2] = [await makeUser(), await makeUser("SUPPLIER"), await makeUser("SUPPLIER")];
    const order = await makeOrder(buyer.id, [
      { supplierId: s1.id, priceCents: 1_000, quantity: 2 },
      { supplierId: s1.id, priceCents: 500, quantity: 1 },
      { supplierId: s2.id, priceCents: 7_000, quantity: 1 },
    ]);
    await prisma.$transaction((tx) => createPayouts(tx, order.id));

    const rows = await prisma.supplierPayout.findMany({ where: { orderId: order.id } });
    expect(rows).toHaveLength(2);
    const bySupplier = Object.fromEntries(rows.map((r) => [r.supplierId, r]));
    expect(bySupplier[s1.id]).toMatchObject({ status: "ON_HOLD", goodsCents: 2_500, grossCents: 2_500, netCents: 2_500 });
    expect(bySupplier[s2.id]).toMatchObject({ status: "ON_HOLD", goodsCents: 7_000, netCents: 7_000 });
  });

  it("goes DUE only after both payment and arrival, then stays PAID", async () => {
    const [buyer, s] = [await makeUser(), await makeUser("SUPPLIER")];
    const order = await makeOrder(buyer.id, [{ supplierId: s.id, priceCents: 10_000, quantity: 1 }]);
    await prisma.$transaction((tx) => createPayouts(tx, order.id));
    const status = async () => (await prisma.supplierPayout.findFirstOrThrow({ where: { orderId: order.id } })).status;

    // Goods arrive first: still on hold, nothing has been paid.
    await prisma.orderItem.updateMany({ where: { orderId: order.id }, data: { status: "FULFILLED", fulfilledAt: new Date() } });
    await prisma.order.update({ where: { id: order.id }, data: { status: "COMPLETED" } });
    await prisma.$transaction((tx) => syncPayouts(tx, order.id));
    expect(await status()).toBe("ON_HOLD");

    // Money arrives: settleInvoice releases it.
    await payInFull(order.id, 10_000);
    expect(await status()).toBe("DUE");

    await prisma.supplierPayout.updateMany({ where: { orderId: order.id }, data: { status: "PAID", paidAt: new Date() } });
    await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
    await prisma.$transaction((tx) => syncPayouts(tx, order.id));
    expect(await status()).toBe("PAID");
  });

  it("uses the commission rate stored on the order and recalculates after a partial cancel", async () => {
    const [buyer, s] = [await makeUser(), await makeUser("SUPPLIER")];
    const order = await makeOrder(
      buyer.id,
      [
        { supplierId: s.id, priceCents: 60_000, quantity: 1 },
        { supplierId: s.id, priceCents: 40_000, quantity: 1 },
      ],
      { commissionBps: 500 }
    );
    await prisma.$transaction((tx) => createPayouts(tx, order.id));
    let row = await prisma.supplierPayout.findFirstOrThrow({ where: { orderId: order.id } });
    expect(row).toMatchObject({ goodsCents: 100_000, commissionCents: 5_000, netCents: 95_000 });

    await prisma.orderItem.update({ where: { id: order.items[1].id }, data: { status: "CANCELLED" } });
    await prisma.$transaction((tx) => syncPayouts(tx, order.id));
    row = await prisma.supplierPayout.findFirstOrThrow({ where: { orderId: order.id } });
    expect(row).toMatchObject({ goodsCents: 60_000, commissionCents: 3_000, netCents: 57_000 });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).commissionCents).toBe(3_000);
  });

  it("cancels unpaid payouts with the order", async () => {
    const [buyer, s] = [await makeUser(), await makeUser("SUPPLIER")];
    const order = await makeOrder(buyer.id, [{ supplierId: s.id, priceCents: 5_000, quantity: 1 }]);
    await prisma.$transaction((tx) => createPayouts(tx, order.id));
    await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
    await prisma.$transaction((tx) => syncPayouts(tx, order.id));
    expect((await prisma.supplierPayout.findFirstOrThrow({ where: { orderId: order.id } })).status).toBe("CANCELLED");
  });

  it("keeps a supplier's payout record when someone tries to delete the supplier", async () => {
    const [buyer, s] = [await makeUser(), await makeUser("SUPPLIER")];
    const order = await makeOrder(buyer.id, [{ supplierId: s.id, priceCents: 5_000, quantity: 1 }]);
    await prisma.$transaction((tx) => createPayouts(tx, order.id));
    await expect(prisma.user.delete({ where: { id: s.id } })).rejects.toThrow();
  });
});
