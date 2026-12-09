import { prisma } from "@/lib/prisma";
import { actingOrg, buyerOrgIdFor, buyerRecipients, memberIdsWithScope } from "@/lib/org";
import type { CurrentUser } from "@/lib/current-user";

/**
 * Who may talk about a quote: the buyer's organization (with BUY), the
 * quoting organization, and admins. Everyone else gets null, answered as 404.
 */
export async function quoteParty(me: Pick<CurrentUser, "id" | "role">, requestId: string, quoteId: string) {
  const quote = await prisma.quote.findUnique({
    where: { id: quoteId },
    select: {
      id: true, status: true, supplierId: true, supplierOrgId: true, requestId: true,
      request: { select: { id: true, title: true, number: true, buyerId: true, buyerOrgId: true } },
    },
  });
  if (!quote || quote.requestId !== requestId) return null;
  const org = await actingOrg(me);
  const side =
    buyerOrgIdFor(org) === quote.request.buyerOrgId ? "BUYER" : org.orgId === quote.supplierOrgId ? "SUPPLIER" : me.role === "ADMIN" ? "ADMIN" : null;
  if (!side) return null;
  return { quote, side: side as "BUYER" | "SUPPLIER" | "ADMIN" };
}

/** The people on the other side of a quote conversation. */
export async function otherSide(quote: { supplierId: string; supplierOrgId: string; request: { buyerId: string; buyerOrgId: string } }, side: string, actorId: string) {
  return side === "SUPPLIER"
    ? buyerRecipients(quote.request.buyerOrgId, quote.request.buyerId)
    : [...new Set([quote.supplierId, ...(await memberIdsWithScope(quote.supplierOrgId, "SELL"))])].filter((id) => id !== actorId);
}
