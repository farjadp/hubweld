import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  INVITE_TTL_DAYS,
  SCOPES,
  effectiveScopes,
  hashInviteToken,
  isManager,
  newInviteToken,
  parseScopes,
  type ActingOrg,
  type OrgRole,
  type Scope,
} from "@/lib/org";

/**
 * Team management for an organization: members, roles, scopes, invitations.
 * Routes under /api/org are thin wrappers around these functions, which throw
 * TeamError with the HTTP status to answer. See docs/specs/organizations.md §4 and §6.
 */

export class TeamError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "TeamError";
  }
}

const DAY_MS = 86_400_000;

export type MemberView = {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: OrgRole;
  scopes: Scope[];
  isYou: boolean;
  joinedAt: string;
};

export async function listMembers(org: ActingOrg): Promise<MemberView[]> {
  const rows = await prisma.membership.findMany({
    where: { organizationId: org.orgId },
    include: { user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((m) => ({
    id: m.id,
    userId: m.userId,
    name: m.user.name,
    email: m.user.email,
    role: m.role as OrgRole,
    scopes: [...effectiveScopes(m.role, m.scopes)],
    isYou: m.userId === org.userId,
    joinedAt: m.createdAt.toISOString(),
  }));
}

/**
 * Run a change to memberships and refuse it if it leaves the organization with
 * no OWNER. The check runs after the write inside a serializable transaction,
 * so two owners demoting each other at once cannot both succeed.
 */
async function withOwnerGuard(orgId: string, change: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
  try {
    await prisma.$transaction(
      async (tx) => {
        await change(tx);
        const owners = await tx.membership.count({ where: { organizationId: orgId, role: "OWNER" } });
        if (owners === 0) throw new TeamError(409, "A company needs at least one owner. Make someone else an owner first.");
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034") {
      throw new TeamError(409, "Someone else changed the team at the same moment. Try again.");
    }
    throw e;
  }
}

async function memberOf(org: ActingOrg, membershipId: string) {
  const m = await prisma.membership.findUnique({ where: { id: membershipId } });
  if (!m || m.organizationId !== org.orgId) throw new TeamError(404, "Member not found");
  return m;
}

/** OWNER may do anything; ADMIN may not touch an OWNER or make one. */
function assertMayManage(org: ActingOrg, target: { role: string }, newRole?: string): void {
  if (!isManager(org)) throw new TeamError(403, "Only owners and admins can manage the team.");
  if (org.role === "ADMIN" && (target.role === "OWNER" || newRole === "OWNER")) {
    throw new TeamError(403, "Only an owner can change an owner or make someone an owner.");
  }
}

export async function updateMember(
  org: ActingOrg,
  membershipId: string,
  input: { role?: OrgRole; scopes?: Scope[] }
): Promise<void> {
  const m = await memberOf(org, membershipId);
  assertMayManage(org, m, input.role);
  const data: { role?: string; scopes?: string } = {};
  if (input.role) data.role = input.role;
  if (input.scopes) data.scopes = [...new Set(input.scopes)].join(",");
  await withOwnerGuard(org.orgId, async (tx) => {
    // Conditional on the role we read, so a concurrent change is not overwritten blindly.
    const { count } = await tx.membership.updateMany({ where: { id: m.id, role: m.role }, data });
    if (count === 0) throw new TeamError(409, "This member changed meanwhile. Reload and try again.");
  });
}

/** Remove a member, or leave when it is yourself. The last owner cannot go. */
export async function removeMember(org: ActingOrg, membershipId: string): Promise<void> {
  const m = await memberOf(org, membershipId);
  if (m.userId !== org.userId) assertMayManage(org, m);
  const personal = await prisma.organization.findUnique({ where: { id: org.orgId }, select: { personalUserId: true } });
  if (personal?.personalUserId === m.userId) {
    throw new TeamError(409, "This is that person's own account organization; it cannot be left. Transfer ownership instead.");
  }
  await withOwnerGuard(org.orgId, async (tx) => {
    await tx.membership.delete({ where: { id: m.id } });
    // They act for their own organization again from the next request.
    await tx.user.updateMany({ where: { id: m.userId, activeOrgId: org.orgId }, data: { activeOrgId: null } });
  });
}

// ---- Invitations ----

export type InvitationView = { id: string; email: string; role: string; scopes: Scope[]; expiresAt: string };

export async function listInvitations(org: ActingOrg): Promise<InvitationView[]> {
  if (!isManager(org)) throw new TeamError(403, "Only owners and admins can see invitations.");
  const rows = await prisma.invitation.findMany({
    where: { organizationId: org.orgId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((i) => ({ id: i.id, email: i.email, role: i.role, scopes: parseScopes(i.scopes), expiresAt: i.expiresAt.toISOString() }));
}

/**
 * Create an invitation and return the raw token (it goes into the emailed link
 * and is never stored). A newer invitation to the same address replaces the old.
 */
export async function createInvitation(
  org: ActingOrg,
  input: { email: string; role: "ADMIN" | "MEMBER" | "OWNER"; scopes: Scope[] },
  now: Date = new Date()
): Promise<{ id: string; token: string; expiresAt: Date }> {
  assertMayManage(org, { role: "MEMBER" }, input.role);
  const email = input.email.trim().toLowerCase();
  const members = await prisma.membership.findMany({ where: { organizationId: org.orgId }, select: { user: { select: { email: true } } } });
  if (members.some((m) => m.user.email.toLowerCase() === email)) throw new TeamError(409, "That person is already on the team.");

  const token = newInviteToken();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_DAYS * DAY_MS);
  const scopes = input.role === "MEMBER" ? [...new Set(input.scopes)] : [...SCOPES];
  const inv = await prisma.$transaction(async (tx) => {
    await tx.invitation.updateMany({
      where: { organizationId: org.orgId, email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    return tx.invitation.create({
      data: { organizationId: org.orgId, email, role: input.role, scopes: scopes.join(","), tokenHash: hashInviteToken(token), invitedById: org.userId, expiresAt },
    });
  });
  return { id: inv.id, token, expiresAt };
}

export async function revokeInvitation(org: ActingOrg, invitationId: string): Promise<void> {
  if (!isManager(org)) throw new TeamError(403, "Only owners and admins can manage the team.");
  const { count } = await prisma.invitation.updateMany({
    where: { id: invitationId, organizationId: org.orgId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (count === 0) throw new TeamError(404, "Invitation not found");
}

/** What the invite page shows before the person accepts. Null when the link is dead. */
export async function previewInvitation(token: string, now: Date = new Date()) {
  const inv = await prisma.invitation.findUnique({
    where: { tokenHash: hashInviteToken(token) },
    include: { organization: { select: { name: true } } },
  });
  if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt <= now) return null;
  const inviter = await prisma.user.findUnique({ where: { id: inv.invitedById }, select: { name: true } });
  return { email: inv.email, organizationName: inv.organization.name, role: inv.role, invitedBy: inviter?.name ?? "" };
}

/**
 * Accept an invitation as the signed-in user. The account's email must be the
 * invited one, so a forwarded link cannot be used by someone else. The user
 * then acts for the organization.
 */
export async function acceptInvitation(
  user: { id: string; email: string },
  token: string,
  now: Date = new Date()
): Promise<{ organizationId: string }> {
  const inv = await prisma.invitation.findUnique({ where: { tokenHash: hashInviteToken(token) } });
  if (!inv || inv.revokedAt || inv.expiresAt <= now) throw new TeamError(404, "This invitation is no longer valid. Ask for a new one.");
  if (inv.acceptedAt) throw new TeamError(409, "This invitation was already used.");
  if (inv.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new TeamError(403, `This invitation is for ${inv.email}. Sign in with that address to accept it.`);
  }

  await prisma.$transaction(async (tx) => {
    // Conditional, so the same link cannot be accepted twice in parallel.
    const { count } = await tx.invitation.updateMany({ where: { id: inv.id, acceptedAt: null, revokedAt: null }, data: { acceptedAt: now } });
    if (count === 0) throw new TeamError(409, "This invitation was already used.");
    await tx.membership.upsert({
      where: { organizationId_userId: { organizationId: inv.organizationId, userId: user.id } },
      create: { organizationId: inv.organizationId, userId: user.id, role: inv.role, scopes: inv.scopes },
      update: {},
    });
    // An organization with a second member is a company.
    await tx.organization.update({ where: { id: inv.organizationId }, data: { kind: "COMPANY" } });
    await tx.user.update({ where: { id: user.id }, data: { activeOrgId: inv.organizationId } });
  });
  return { organizationId: inv.organizationId };
}

/** Act for another organization the user belongs to (web). */
export async function switchOrg(userId: string, organizationId: string): Promise<void> {
  const m = await prisma.membership.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  if (!m) throw new TeamError(404, "Organization not found");
  await prisma.user.update({ where: { id: userId }, data: { activeOrgId: organizationId } });
}

/** Every organization the user belongs to, for the switcher. */
export async function myOrganizations(userId: string) {
  const rows = await prisma.membership.findMany({
    where: { userId },
    include: { organization: { select: { id: true, name: true, kind: true, isSupplier: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((m) => ({ id: m.organization.id, name: m.organization.name, kind: m.organization.kind, isSupplier: m.organization.isSupplier, role: m.role }));
}

export async function updateOrganization(
  org: ActingOrg,
  input: { name?: string; legalName?: string; taxNumber?: string; country?: string; salesContactUserId?: string | null }
): Promise<void> {
  if (!isManager(org)) throw new TeamError(403, "Only owners and admins can edit the company.");
  if (input.salesContactUserId) {
    const m = await prisma.membership.findUnique({
      where: { organizationId_userId: { organizationId: org.orgId, userId: input.salesContactUserId } },
    });
    if (!m) throw new TeamError(400, "The sales contact must be a member of the team.");
  }
  await prisma.organization.update({ where: { id: org.orgId }, data: input });
}
