// Seeds need an owner organization for every product since migration B.
// Mirrors ensurePersonalOrg in src/lib/org.ts for scripts that cannot import it.

const SCOPES = "BUY,SELL,FINANCE";

function slugify(s) {
  const base = String(s || "org").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "org";
  return `${base}-${Math.random().toString(36).slice(2, 8)}`;
}

/** The user's personal organization, created (approved) if missing. */
export async function personalOrgId(prisma, userId) {
  const existing = await prisma.organization.findUnique({ where: { personalUserId: userId }, select: { id: true } });
  if (existing) return existing.id;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, role: true, supplierProfile: { select: { id: true, businessName: true, approved: true } } },
  });
  if (!user) throw new Error(`personalOrgId: no user ${userId}`);
  const now = new Date();
  const isSupplier = user.role === "SUPPLIER" || !!user.supplierProfile;
  const name = user.supplierProfile?.businessName || user.name;
  const org = await prisma.organization.create({
    data: {
      name,
      slug: slugify(name),
      kind: "PERSONAL",
      personalUserId: userId,
      isSupplier,
      supplierApprovedAt: isSupplier && (user.supplierProfile?.approved ?? true) ? now : null,
      buyerApprovedAt: now,
      salesContactUserId: isSupplier ? userId : null,
      memberships: { create: { userId, role: "OWNER", scopes: SCOPES } },
    },
  });
  if (user.supplierProfile) {
    await prisma.supplierProfile.updateMany({ where: { userId, organizationId: null }, data: { organizationId: org.id } });
  }
  return org.id;
}
