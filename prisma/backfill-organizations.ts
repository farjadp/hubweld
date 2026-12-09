/**
 * Organizations backfill (docs/specs/organizations.md §7 step 2).
 *
 * Gives every user a personal organization and hands it the user's existing
 * products, order lines, payouts, quotes, orders and requests. The app does
 * the same lazily the first time a user signs in, so this script is only
 * needed before migration B makes the owner columns required, or to finish
 * the job for users who have not been back. Idempotent: run it as often as
 * you like.
 *
 *   DATABASE_URL=... npx tsx prisma/backfill-organizations.ts
 */
import { prisma } from "../src/lib/prisma";
import { adoptUserRecords, ensurePersonalOrg } from "../src/lib/org";

async function main() {
  const users = await prisma.user.findMany({ select: { id: true }, orderBy: { createdAt: "asc" } });
  let created = 0;
  for (const u of users) {
    const before = await prisma.organization.count({ where: { personalUserId: u.id } });
    const orgId = await ensurePersonalOrg(u.id);
    // Also picks up rows written without an owner after the organization existed.
    await adoptUserRecords(u.id, orgId);
    if (before === 0) created++;
  }

  const missing = {
    products: await prisma.product.count({ where: { organizationId: null } }),
    orderItems: await prisma.orderItem.count({ where: { supplierOrgId: null } }),
    payouts: await prisma.supplierPayout.count({ where: { supplierOrgId: null } }),
    quotes: await prisma.quote.count({ where: { supplierOrgId: null } }),
    orders: await prisma.order.count({ where: { buyerOrgId: null } }),
    requests: await prisma.request.count({ where: { buyerOrgId: null } }),
  };
  console.log(`users: ${users.length}, personal organizations created: ${created}`);
  console.log("rows still without an owner organization:", missing);
  if (Object.values(missing).some((n) => n > 0)) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
