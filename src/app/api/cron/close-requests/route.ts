import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buyerRecipients } from "@/lib/org";
import { cronAuthorised } from "@/lib/cron";
import { notifyUsers } from "@/lib/push";
import { sendMailSafe } from "@/lib/email";
import { asLocale, button, htmlT, layout, strong, textT } from "@/lib/email-templates";
import { sourcingEmails } from "@/lib/i18n/messages/emails";
import { url } from "@/lib/site";
import { AWARD_WINDOW_DAYS, cancelRequest } from "@/lib/requests";

export const dynamic = "force-dynamic";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * Hourly housekeeping for the Request Board. Every read already treats a
 * request past its close as CLOSED, so nothing waits on this; it persists
 * the change and sends the messages that time alone triggers:
 *
 *  1. OPEN past closesAt → CLOSED; the buyer is told to compare the quotes.
 *  2. CLOSED with no award for AWARD_WINDOW_DAYS → CANCELLED; quotes close.
 *  3. Closing within 23–24 h with no quotes → a nudge to the buyer. The
 *     one-hour window means an hourly run sends it once, with no flag to store.
 *
 * Idempotent. Run by .github/workflows/hourly-cron.yml.
 */
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const now = new Date();

  // 1. Close.
  const toClose = await prisma.request.findMany({
    where: { status: "OPEN", closesAt: { lte: now } },
    select: { id: true, title: true, buyerId: true, buyerOrgId: true, buyer: { select: { email: true, name: true, locale: true } }, _count: { select: { quotes: { where: { status: "SUBMITTED" } } } } },
    take: 500,
  });
  for (const r of toClose) {
    const { count } = await prisma.request.updateMany({ where: { id: r.id, status: "OPEN", closesAt: { lte: now } }, data: { status: "CLOSED" } });
    if (count === 0) continue;
    const n = r._count.quotes;
    notifyUsers(await buyerRecipients(r.buyerOrgId, r.buyerId), {
      title: `Closed: ${r.title}`,
      body: n ? `Compare ${n} quote${n === 1 ? "" : "s"} and award one within ${AWARD_WINDOW_DAYS} days.` : "No supplier quoted. You can post it again.",
      data: { type: "request", requestId: r.id },
    });
    if (n > 0) {
      const locale = asLocale(r.buyer.locale);
      const t = textT(sourcingEmails, locale);
      const h = htmlT(sourcingEmails, locale);
      const one = n === 1;
      const link = url(`/requests/${r.id}`);
      await sendMailSafe({
        to: r.buyer.email,
        subject: t(one ? "closedSubjectOne" : "closedSubjectMany", { n, title: r.title }),
        text: t(one ? "closedTextOne" : "closedTextMany", { n, title: r.title, days: AWARD_WINDOW_DAYS, link }),
        html: layout({
          locale,
          preheader: t(one ? "closedPreheaderOne" : "closedPreheaderMany", { n }),
          heading: t("closedHeading"),
          body: `<p style="margin:0 0 14px 0;">${h(one ? "closedBodyOne" : "closedBodyMany", { name: r.buyer.name, n, days: AWARD_WINDOW_DAYS }, { title: strong(r.title, locale) })}</p>${button(link, t("compareQuotes"), locale)}`,
        }),
      });
    }
  }

  // 2. Expire.
  const toExpire = await prisma.request.findMany({
    where: { status: { in: ["OPEN", "CLOSED"] }, closesAt: { lte: new Date(now.getTime() - AWARD_WINDOW_DAYS * DAY) } },
    select: { id: true, title: true, buyerId: true, buyerOrgId: true },
    take: 500,
  });
  for (const r of toExpire) {
    const suppliers = await prisma.$transaction((tx) => cancelRequest(tx, r.id));
    notifyUsers(suppliers, { title: r.title, body: "The buyer did not award this request, so your quote is closed.", data: { type: "request", requestId: r.id } });
    notifyUsers(await buyerRecipients(r.buyerOrgId, r.buyerId), { title: `Cancelled: ${r.title}`, body: `Nothing was awarded within ${AWARD_WINDOW_DAYS} days.`, data: { type: "request", requestId: r.id } });
  }

  // 2b. A partly awarded request whose award window has ended is done: the
  // lines left over were not awarded, and their open quotes close.
  const toFinish = await prisma.request.findMany({
    where: { status: "PARTIALLY_AWARDED", closesAt: { lte: new Date(now.getTime() - AWARD_WINDOW_DAYS * DAY) } },
    select: { id: true, title: true },
    take: 500,
  });
  for (const r of toFinish) {
    const suppliers = await prisma.$transaction(async (tx) => {
      const { count } = await tx.request.updateMany({ where: { id: r.id, status: "PARTIALLY_AWARDED" }, data: { status: "AWARDED" } });
      if (count === 0) return [];
      const open = await tx.quote.findMany({ where: { requestId: r.id, status: "SUBMITTED" }, select: { supplierId: true } });
      await tx.quote.updateMany({ where: { requestId: r.id, status: "SUBMITTED" }, data: { status: "REJECTED" } });
      return open.map((q) => q.supplierId);
    });
    notifyUsers(suppliers, { title: r.title, body: "The buyer did not award your lines, so your quote is closed.", data: { type: "request", requestId: r.id } });
  }

  // 3. Nudge.
  const quiet = await prisma.request.findMany({
    where: {
      status: "OPEN",
      closesAt: { gt: new Date(now.getTime() + 23 * HOUR), lte: new Date(now.getTime() + 24 * HOUR) },
      quotes: { none: { status: "SUBMITTED" } },
    },
    select: { id: true, title: true, buyerId: true, buyerOrgId: true },
    take: 500,
  });
  for (const r of quiet) {
    notifyUsers(await buyerRecipients(r.buyerOrgId, r.buyerId), {
      title: r.title,
      body: "Closes in 24 hours with no quotes yet. Extending it once can help.",
      data: { type: "request", requestId: r.id },
    });
  }

  return NextResponse.json({ closed: toClose.length, expired: toExpire.length, finished: toFinish.length, nudged: quiet.length });
}
