import { prisma } from "@/lib/prisma";
import { memberIdsWithScope } from "@/lib/org";
import { notifyUsers } from "@/lib/push";
import { sendMailSafe } from "@/lib/email";
import { button, escapeHtml, layout } from "@/lib/email-templates";
import { url } from "@/lib/site";

/** Server-only messages for the surplus auction (spec §8). Never throws. */

export async function sellerIds(sellerOrgId: string): Promise<string[]> {
  return memberIdsWithScope(sellerOrgId, "SELL");
}

export function push(userIds: string[], title: string, body: string, auctionId: string): void {
  notifyUsers(userIds, { title, body, data: { type: "auction", auctionId } });
}

export async function email(userIds: string[], subject: string, heading: string, paragraphs: string[], path: string, cta: string): Promise<void> {
  if (userIds.length === 0) return;
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { email: true } });
  const link = url(path);
  await Promise.all(
    users.map((u) =>
      sendMailSafe({
        to: u.email,
        subject,
        html: layout({
          preheader: paragraphs[0] ?? subject,
          heading,
          body: paragraphs.map((p) => `<p style="margin:0 0 12px 0;">${escapeHtml(p)}</p>`).join("") + button(link, cta),
        }),
        text: `${paragraphs.join("\n\n")}\n\n${link}`,
      })
    )
  );
}

/** At most one "new bid" push per lot per 15 minutes. */
export async function newBidNotice(auction: { id: string; title: string; sellerOrgId: string; lastBidNoticeAt: Date | null }, now: Date): Promise<void> {
  if (auction.lastBidNoticeAt && now.getTime() - auction.lastBidNoticeAt.getTime() < 15 * 60_000) return;
  const { count } = await prisma.auction.updateMany({
    where: { id: auction.id, OR: [{ lastBidNoticeAt: null }, { lastBidNoticeAt: { lt: new Date(now.getTime() - 15 * 60_000) } }] },
    data: { lastBidNoticeAt: now },
  });
  if (count === 0) return;
  push(await sellerIds(auction.sellerOrgId), "New bid on your lot", auction.title, auction.id);
}
