import { prisma } from "@/lib/prisma";
import { memberIdsWithScope } from "@/lib/org";
import { notifyUsers } from "@/lib/push";
import { sendMailSafe } from "@/lib/email";
import { asLocale, button, escapeHtml, layout, textT } from "@/lib/email-templates";
import type { Locale } from "@/lib/i18n/config";
import { formatDate } from "@/lib/i18n/translate";
import { auctionEmails } from "@/lib/i18n/messages/emails";
import { url } from "@/lib/site";

/** Server-only messages for the surplus auction (spec §8). Never throws. Push stays English (mobile). */

export async function sellerIds(sellerOrgId: string): Promise<string[]> {
  return memberIdsWithScope(sellerOrgId, "SELL");
}

export function push(userIds: string[], title: string, body: string, auctionId: string): void {
  notifyUsers(userIds, { title, body, data: { type: "auction", auctionId } });
}

/**
 * An auction email, as data: the text is written per recipient language from
 * src/lib/i18n/messages/emails.ts (auctionEmails), so callers never pass copy.
 */
export type AuctionEmail =
  | { kind: "won"; title: string }
  | { kind: "closed"; title: string; bids: number; awardDeadline: Date };

type Rendered = { subject: string; heading: string; paragraphs: string[]; cta: string };

export function renderAuctionEmail(notice: AuctionEmail, locale: Locale): Rendered {
  const t = textT(auctionEmails, locale);
  switch (notice.kind) {
    case "won":
      return {
        subject: t("wonSubject", { title: notice.title }),
        heading: t("wonHeading"),
        paragraphs: [t("wonLead", { title: notice.title }), t("wonNext")],
        cta: t("wonCta"),
      };
    case "closed": {
      const n = notice.bids;
      const deadline = formatDate(notice.awardDeadline, locale, { month: "long", day: "numeric" });
      return {
        subject: t("closedSubject", { title: notice.title }),
        heading: t("closedHeading"),
        paragraphs: [
          t(n === 1 ? "closedLeadOne" : "closedLeadMany", { title: notice.title, n }),
          n ? t("closedChoose", { date: deadline }) : t("closedNoBids"),
        ],
        cta: t("closedCta"),
      };
    }
  }
}

/**
 * Email each user in their own language. Recipients are grouped by locale so
 * the message is rendered once per language; each still gets a separate email
 * so addresses are never shared.
 */
export async function email(userIds: string[], notice: AuctionEmail, path: string): Promise<void> {
  if (userIds.length === 0) return;
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { email: true, locale: true } });
  const groups = new Map<Locale, string[]>();
  for (const u of users) {
    const locale = asLocale(u.locale);
    groups.set(locale, [...(groups.get(locale) ?? []), u.email]);
  }
  const link = url(path);
  const sends: Promise<void>[] = [];
  for (const [locale, emails] of groups) {
    const r = renderAuctionEmail(notice, locale);
    const html = layout({
      locale,
      preheader: r.paragraphs[0] ?? r.subject,
      heading: r.heading,
      body: r.paragraphs.map((p) => `<p style="margin:0 0 12px 0;">${escapeHtml(p)}</p>`).join("") + button(link, r.cta, locale),
    });
    const text = `${r.paragraphs.join("\n\n")}\n\n${link}`;
    for (const to of emails) sends.push(sendMailSafe({ to, subject: r.subject, html, text }));
  }
  await Promise.all(sends);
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
