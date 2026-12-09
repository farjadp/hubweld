import { createHash, randomBytes } from "crypto";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { CurrentUser } from "@/lib/current-user";

/**
 * Organizations: who owns B2B records, and what a user may do for them.
 *
 * A user acts on behalf of one organization at a time (the "acting org"). Every
 * user has a personal organization, created on first use, so a one-person
 * account is simply an organization with one member. Records keep the user who
 * acted (supplierId, buyerId) and gain the organization that owns them
 * (organizationId, supplierOrgId, buyerOrgId). Routes ask this module, never
 * compare ids themselves. See docs/specs/organizations.md §5.
 */

export const SCOPES = ["BUY", "SELL", "FINANCE"] as const;
export type Scope = (typeof SCOPES)[number];
export const ORG_ROLES = ["OWNER", "ADMIN", "MEMBER"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export type ActingOrg = {
  orgId: string;
  name: string;
  kind: string;
  role: OrgRole;
  scopes: Set<Scope>;
  isSupplier: boolean;
  supplierApproved: boolean;
  buyerApproved: boolean;
  userId: string;
};

type Tx = Prisma.TransactionClient;

/** OWNER and ADMIN hold every scope; a MEMBER holds the ones listed. */
export function effectiveScopes(role: string, scopesCsv: string): Set<Scope> {
  if (role === "OWNER" || role === "ADMIN") return new Set(SCOPES);
  return new Set(parseScopes(scopesCsv));
}

export function parseScopes(csv: string): Scope[] {
  return csv
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s): s is Scope => (SCOPES as readonly string[]).includes(s));
}

export function hasScope(org: ActingOrg, scope: Scope): boolean {
  return org.scopes.has(scope);
}

/** The record check: does the acting organization own this row? */
export function ownedBy(org: ActingOrg, ownerOrgId: string | null | undefined): boolean {
  return !!ownerOrgId && ownerOrgId === org.orgId;
}

export function isManager(org: ActingOrg): boolean {
  return org.role === "OWNER" || org.role === "ADMIN";
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "org"}-${randomBytes(3).toString("hex")}`;
}

/**
 * The user's personal organization, created (with an OWNER membership) if it
 * does not exist yet. On creation it also takes ownership of the user's existing
 * records, so a user who signed up before organizations existed keeps
 * everything they had. Idempotent and safe under concurrency: the
 * personalUserId unique key lets only one creation win.
 */
export async function ensurePersonalOrg(userId: string): Promise<string> {
  const existing = await prisma.organization.findUnique({ where: { personalUserId: userId }, select: { id: true } });
  if (existing) return existing.id;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, role: true, createdAt: true, supplierProfile: { select: { businessName: true, approved: true } } },
  });
  if (!user) throw new Error(`ensurePersonalOrg: no user ${userId}`);

  const now = new Date();
  const isSupplier = user.role === "SUPPLIER" || !!user.supplierProfile;
  try {
    return await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: user.supplierProfile?.businessName || user.name,
          slug: slugify(user.supplierProfile?.businessName || user.name),
          kind: "PERSONAL",
          personalUserId: userId,
          isSupplier,
          supplierApprovedAt: user.supplierProfile?.approved ? now : null,
          // Accounts older than BUYER_APPROVAL_SINCE are grandfathered (spec §4).
          buyerApprovedAt: buyerApprovalRequired(user.createdAt) ? null : now,
          salesContactUserId: isSupplier ? userId : null,
          memberships: { create: { userId, role: "OWNER", scopes: SCOPES.join(",") } },
        },
      });
      await adoptRecords(tx, userId, org.id);
      return org.id;
    });
  } catch (e) {
    // Another request created it first.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const again = await prisma.organization.findUnique({ where: { personalUserId: userId }, select: { id: true } });
      if (again) return again.id;
    }
    throw e;
  }
}

/**
 * Give a personal organization the records its user created without an owner
 * organization (before organizations existed). Exported for the backfill.
 */
export async function adoptUserRecords(userId: string, orgId: string): Promise<void> {
  await prisma.$transaction((tx) => adoptRecords(tx, userId, orgId));
}

async function adoptRecords(tx: Tx, userId: string, orgId: string): Promise<void> {
  await tx.product.updateMany({ where: { supplierId: userId, organizationId: null }, data: { organizationId: orgId } });
  await tx.orderItem.updateMany({ where: { supplierId: userId, supplierOrgId: null }, data: { supplierOrgId: orgId } });
  await tx.supplierPayout.updateMany({ where: { supplierId: userId, supplierOrgId: null }, data: { supplierOrgId: orgId } });
  await tx.quote.updateMany({ where: { supplierId: userId, supplierOrgId: null }, data: { supplierOrgId: orgId } });
  await tx.order.updateMany({ where: { buyerId: userId, buyerOrgId: null }, data: { buyerOrgId: orgId } });
  await tx.request.updateMany({ where: { buyerId: userId, buyerOrgId: null }, data: { buyerOrgId: orgId } });
  await tx.supplierProfile.updateMany({ where: { userId, organizationId: null }, data: { organizationId: orgId } });
}

/**
 * Keep an organization's supplier flags in step with its user's supplier role
 * and SupplierProfile.approved, which admins still edit. Call after anything
 * that changes either. Phase 1 only: the profile folds into the organization
 * in migration C (spec §7 step 6).
 */
export async function syncSupplierOrg(userId: string): Promise<void> {
  const personalId = await ensurePersonalOrg(userId);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, supplierProfile: { select: { id: true, approved: true, organizationId: true } } },
  });
  if (!user) return;
  const profile = user.supplierProfile;
  const orgId = profile?.organizationId ?? personalId;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { supplierApprovedAt: true, salesContactUserId: true } });
  if (!org) return;
  const isSupplier = user.role === "SUPPLIER" || !!profile;
  await prisma.organization.update({
    where: { id: orgId },
    data: {
      isSupplier,
      supplierApprovedAt: profile?.approved ? org.supplierApprovedAt ?? new Date() : null,
      salesContactUserId: org.salesContactUserId ?? (isSupplier ? userId : null),
    },
  });
  if (profile && !profile.organizationId) {
    await prisma.supplierProfile.update({ where: { id: profile.id }, data: { organizationId: orgId } });
  }
}

/** The X-Org header the mobile app sends; absent on the web and in tests. */
async function requestedOrgId(): Promise<string | null> {
  try {
    return (await headers()).get("x-org")?.trim() || null;
  } catch {
    return null; // outside a request (scripts, tests)
  }
}

/**
 * The organization the user is acting for: the X-Org header (mobile), else
 * User.activeOrgId (web), else the personal organization. A header or stored
 * id the user is no longer a member of falls back to the personal one, so a
 * removed member immediately loses access to the old organization's records.
 */
export async function actingOrg(me: Pick<CurrentUser, "id">): Promise<ActingOrg> {
  const personalId = await ensurePersonalOrg(me.id);
  const user = await prisma.user.findUnique({ where: { id: me.id }, select: { activeOrgId: true } });
  const wanted = (await requestedOrgId()) ?? user?.activeOrgId ?? personalId;

  const membership =
    (await findMembership(me.id, wanted)) ?? (wanted !== personalId ? await findMembership(me.id, personalId) : null);
  if (!membership) throw new Error(`actingOrg: user ${me.id} has no membership in its personal organization`);

  const o = membership.organization;
  return {
    orgId: o.id,
    name: o.name,
    kind: o.kind,
    role: membership.role as OrgRole,
    scopes: effectiveScopes(membership.role, membership.scopes),
    isSupplier: o.isSupplier,
    supplierApproved: o.isSupplier && !!o.supplierApprovedAt,
    buyerApproved: !!o.buyerApprovedAt,
    userId: me.id,
  };
}

function findMembership(userId: string, organizationId: string) {
  return prisma.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    include: { organization: true },
  });
}

/**
 * When buyer approval starts (spec §4, decided 2026-12-08). Organizations of
 * users created before this date are grandfathered. Unset means approval is
 * not enforced yet, so deploying the code alone locks nobody out.
 */
export function buyerApprovalSince(): Date | null {
  const raw = process.env.BUYER_APPROVAL_SINCE?.trim();
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function buyerApprovalRequired(userCreatedAt: Date): boolean {
  const since = buyerApprovalSince();
  return !!since && userCreatedAt >= since;
}

/**
 * May the acting organization buy (check out, publish or award a request)?
 * It needs BUY and, for organizations that applied after approval began, an
 * approval. Returns the error response to send, or null.
 */
export function buyProblem(org: ActingOrg): NextResponse | null {
  if (!hasScope(org, "BUY")) return scopeMissing("BUY");
  if (!org.buyerApproved) return NextResponse.json({ error: AWAITING_BUYER_APPROVAL }, { status: 403 });
  return null;
}

export const AWAITING_BUYER_APPROVAL =
  "Your company is awaiting approval to buy on HubWeld. We review new companies within one business day.";

export const AWAITING_SELLER_APPROVAL =
  "Your company is awaiting approval to sell. Your products are saved as drafts and can be published once HubWeld has verified the company.";

/** The organization whose purchases the user may see, or null without BUY. */
export function buyerOrgIdFor(org: ActingOrg): string | null {
  return hasScope(org, "BUY") ? org.orgId : null;
}

/** Does the user, acting for its current organization with BUY, own this purchase? */
export async function buysFor(me: Pick<CurrentUser, "id">, buyerOrgId: string | null | undefined): Promise<boolean> {
  if (!buyerOrgId) return false;
  return buyerOrgIdFor(await actingOrg(me)) === buyerOrgId;
}

/** Members to tell about a buyer-side event: the actor and every member with BUY. */
export async function buyerRecipients(buyerOrgId: string | null, actorId: string): Promise<string[]> {
  if (!buyerOrgId) return [actorId];
  return [...new Set([actorId, ...(await memberIdsWithScope(buyerOrgId, "BUY"))])];
}

/**
 * May the acting organization sell? It must be a supplier organization and the
 * member must hold SELL. Returns the error response to send, or null.
 * Approval is checked separately (sellerApprovalProblem) because an unapproved
 * supplier may still build its catalogue.
 */
export function sellProblem(org: ActingOrg): NextResponse | null {
  if (canSell(org)) return null;
  if (!org.isSupplier) return NextResponse.json({ error: "Suppliers only" }, { status: 403 });
  if (!hasScope(org, "SELL")) return scopeMissing("SELL");
  return null;
}

export function scopeMissing(scope: Scope): NextResponse {
  const what = { BUY: "buy", SELL: "sell", FINANCE: "see finances" }[scope];
  return NextResponse.json(
    { error: `Your role in this company does not allow you to ${what}. Ask an owner or admin.` },
    { status: 403 }
  );
}

/** True when the acting organization sells and the member holds SELL. */
export function canSell(org: ActingOrg): boolean {
  return org.isSupplier && hasScope(org, "SELL");
}

/** Members of an organization holding a scope, for notifications. */
export async function memberIdsWithScope(orgId: string, scope: Scope): Promise<string[]> {
  const rows = await prisma.membership.findMany({ where: { organizationId: orgId }, select: { userId: true, role: true, scopes: true } });
  return rows.filter((m) => effectiveScopes(m.role, m.scopes).has(scope)).map((m) => m.userId);
}

/** The owning organization of a product's supplier, for rows written by older paths. */
export async function supplierOrgOf(product: { organizationId: string | null; supplierId: string }): Promise<string> {
  return product.organizationId ?? (await ensurePersonalOrg(product.supplierId));
}

// ---- Invitations ----

export const INVITE_TTL_DAYS = 7;

export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
