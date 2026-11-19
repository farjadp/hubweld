import { prisma } from "@/lib/prisma";

let n = 0;
const uid = () => `${Date.now().toString(36)}${(n++).toString(36)}`;

export async function makeUser(role: "CUSTOMER" | "SUPPLIER" | "WELDER" | "ADMIN" = "CUSTOMER") {
  const id = uid();
  return prisma.user.create({ data: { email: `${role.toLowerCase()}-${id}@test.local`, passwordHash: "x", name: `${role} ${id}`, role } });
}

export async function makeProduct(supplierId: string, opts: { stock?: number; priceCents?: number; status?: string } = {}) {
  const id = uid();
  const category = await prisma.productCategory.upsert({
    where: { slug: "test" },
    create: { slug: "test", name: "Test" },
    update: {},
  });
  return prisma.product.create({
    data: {
      supplierId,
      categoryId: category.id,
      slug: `p-${id}`,
      name: `Product ${id}`,
      priceCents: opts.priceCents ?? 10_000,
      stock: opts.stock ?? 10,
      status: opts.status ?? "ACTIVE",
    },
  });
}

/** An order shaped like checkout makes one: lines across suppliers, PENDING. */
export async function makeOrder(
  buyerId: string,
  lines: Array<{ supplierId: string; priceCents: number; quantity: number; productId?: string | null }>,
  extra: { commissionBps?: number } = {}
) {
  const subtotal = lines.reduce((a, l) => a + l.priceCents * l.quantity, 0);
  return prisma.order.create({
    data: {
      buyerId,
      subtotalCents: subtotal,
      totalCents: subtotal,
      shipName: "Test Buyer",
      shipAddress: "1 Test St",
      shipCity: "Toronto",
      commissionBps: extra.commissionBps ?? 0,
      items: {
        create: lines.map((l, i) => ({
          supplierId: l.supplierId,
          productId: l.productId ?? null,
          nameSnapshot: `Line ${i}`,
          priceCents: l.priceCents,
          quantity: l.quantity,
        })),
      },
    },
    include: { items: true },
  });
}
