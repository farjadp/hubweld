import { prisma } from "@/lib/prisma";
import { contains } from "@/lib/search";
import { SITE_URL } from "@/lib/site";
import { sendMailSafe } from "@/lib/email";
import { layout, button, escapeHtml, htmlT, asLocale, textT } from "@/lib/email-templates";
import { teamEmails } from "@/lib/i18n/messages/emails";

/**
 * Approval of organizations to buy and to sell (docs/specs/organizations.md §4).
 * Admins work the queue at /admin/organizations. Selling approval is mirrored
 * onto SupplierProfile.approved, which /admin/suppliers and the verified badge
 * still read, so the two screens never disagree.
 */

export const APPROVAL_ACTIONS = ["approveBuy", "approveSell", "revokeBuy", "revokeSell", "refuse"] as const;
export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number];

export class ApprovalError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type QueueRow = {
  id: string;
  name: string;
  kind: string;
  legalName: string;
  country: string;
  taxNumber: string;
  isSupplier: boolean;
  buyerApproved: boolean;
  supplierApproved: boolean;
  refused: boolean;
  approvalNote: string;
  createdAt: string;
  owners: { name: string; email: string }[];
  members: number;
};

const rowSelect = {
  id: true,
  name: true,
  kind: true,
  legalName: true,
  country: true,
  taxNumber: true,
  isSupplier: true,
  buyerApprovedAt: true,
  supplierApprovedAt: true,
  refusedAt: true,
  approvalNote: true,
  createdAt: true,
  memberships: { select: { role: true, user: { select: { name: true, email: true } } } },
} as const;

type Row = {
  id: string; name: string; kind: string; legalName: string; country: string; taxNumber: string; isSupplier: boolean;
  buyerApprovedAt: Date | null; supplierApprovedAt: Date | null; refusedAt: Date | null; approvalNote: string; createdAt: Date;
  memberships: { role: string; user: { name: string; email: string } }[];
};

function toRow(o: Row): QueueRow {
  return {
    id: o.id,
    name: o.name,
    kind: o.kind,
    legalName: o.legalName,
    country: o.country,
    taxNumber: o.taxNumber,
    isSupplier: o.isSupplier,
    buyerApproved: !!o.buyerApprovedAt,
    supplierApproved: !!o.supplierApprovedAt,
    refused: !!o.refusedAt,
    approvalNote: o.approvalNote,
    createdAt: o.createdAt.toISOString(),
    owners: o.memberships.filter((m) => m.role === "OWNER").map((m) => m.user),
    members: o.memberships.length,
  };
}

/** Waiting for a decision: not refused, and missing an approval it needs. */
export async function pendingOrganizations(): Promise<QueueRow[]> {
  const rows = await prisma.organization.findMany({
    where: {
      refusedAt: null,
      OR: [{ buyerApprovedAt: null }, { isSupplier: true, supplierApprovedAt: null }],
    },
    select: rowSelect,
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  return (rows as Row[]).map(toRow);
}

/** Search, or (without a query) recently decided organizations, for reversing a decision. */
export async function findOrganizations(q: string): Promise<QueueRow[]> {
  const term = q.trim();
  const rows = await prisma.organization.findMany({
    where: term
      ? {
          OR: [
            { name: contains(term) },
            { legalName: contains(term) },
            { memberships: { some: { user: { email: contains(term) } } } },
          ],
        }
      : {
          // Decided ones only: refused, or fully approved and changed lately.
          OR: [
            { refusedAt: { not: null } },
            {
              updatedAt: { gte: new Date(Date.now() - 14 * 86_400_000) },
              buyerApprovedAt: { not: null },
              OR: [{ isSupplier: false }, { supplierApprovedAt: { not: null } }],
            },
          ],
        },
    select: rowSelect,
    orderBy: { updatedAt: "desc" },
    take: 50,
  });
  return (rows as Row[]).map(toRow);
}

/** Apply an admin decision and tell the organization's owners and admins. */
export async function decide(orgId: string, action: ApprovalAction, note: string): Promise<void> {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, isSupplier: true } });
  if (!org) throw new ApprovalError(404, "Organization not found");
  if ((action === "approveSell" || action === "revokeSell") && !org.isSupplier) {
    throw new ApprovalError(400, "This organization has not applied to sell.");
  }
  const now = new Date();
  const data =
    action === "approveBuy"
      ? { buyerApprovedAt: now, refusedAt: null }
      : action === "approveSell"
        ? { supplierApprovedAt: now, refusedAt: null }
        : action === "revokeBuy"
          ? { buyerApprovedAt: null }
          : action === "revokeSell"
            ? { supplierApprovedAt: null }
            : { refusedAt: now, buyerApprovedAt: null, supplierApprovedAt: null };

  await prisma.$transaction(async (tx) => {
    await tx.organization.update({ where: { id: orgId }, data: { ...data, approvalNote: note } });
    if (action === "approveSell" || action === "revokeSell" || action === "refuse") {
      await tx.supplierProfile.updateMany({ where: { organizationId: orgId }, data: { approved: action === "approveSell" } });
    }
  });

  if (action === "revokeBuy" || action === "revokeSell") return; // ops tells them directly
  const managers = await prisma.membership.findMany({
    where: { organizationId: orgId, role: { in: ["OWNER", "ADMIN"] } },
    select: { user: { select: { email: true, name: true, locale: true } } },
  });
  await Promise.all(managers.map((m) => sendDecisionEmail(m.user, org.name, action, note)));
}

async function sendDecisionEmail(to: { email: string; name: string; locale: string }, orgName: string, action: ApprovalAction, note: string) {
  const locale = asLocale(to.locale);
  const t = textT(teamEmails, locale);
  const h = htmlT(teamEmails, locale);
  const approved = action !== "refuse";
  const buy = action === "approveBuy";
  const subject = approved ? t(buy ? "approvedSubjectBuy" : "approvedSubjectSell", { org: orgName }) : t("refusedSubject", { org: orgName });
  const link = approved ? `${SITE_URL}${buy ? "/shop" : "/dashboard/supplier"}` : `${SITE_URL}/contact`;
  const leadKey = approved ? (buy ? "approvedLeadBuy" : "approvedLeadSell") : "refusedLead";
  const textKey = approved ? (buy ? "approvedTextBuy" : "approvedTextSell") : "refusedLead";
  const names = { name: to.name, org: orgName };
  await sendMailSafe({
    to: to.email,
    subject,
    html: layout({
      locale,
      preheader: subject,
      heading: t(approved ? "approvedHeading" : "refusedHeading"),
      body: `<p style="margin:0 0 12px 0;">${h(leadKey, names)}</p>
        ${note ? `<p style="margin:0 0 12px 0;">${escapeHtml(note)}</p>` : ""}
        ${button(link, t(approved ? (buy ? "goShop" : "openSupplierDashboard") : "contactUs"), locale)}`,
    }),
    text: `${t(textKey, names)}${note ? `\n\n${note}` : ""}\n\n${link}`,
  });
}
