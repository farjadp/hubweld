import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, hasScope } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { requestForm } from "@/lib/i18n/messages/requests-form";
import { requestsShared } from "@/lib/i18n/messages/requests-shared";
import { canPostRequest } from "@/lib/requests";
import { getDisplayCurrency } from "@/lib/currency.server";
import BomWizard from "./BomWizard";

export const dynamic = "force-dynamic";

/**
 * A parts list (BOM), pasted or uploaded, matched against the catalogue by
 * part number. Per line the buyer buys now, asks the matched suppliers, or
 * asks everyone (sourcing-v2 §4). An unapproved buyer can still see matches.
 */
export default async function BomPage() {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/requests/new/bom");
  if (!canPostRequest(me.role)) redirect("/requests");
  const org = await actingOrg(me);
  const locale = await getLocale();
  const t = await getT(requestForm, locale);
  const ts = await getT(requestsShared, locale);
  const blocked = !hasScope(org, "BUY")
    ? ts("noBuyScope", { org: org.name })
    : !org.buyerApproved
      ? `${ts("awaitingBuyerApproval")} ${t("bomCanCheck")}`
      : null;
  const last = await prisma.order.findFirst({ where: { buyerOrgId: org.orgId }, orderBy: { createdAt: "desc" }, select: { shipCity: true, shipRegion: true } });
  const user = last ? null : await prisma.user.findUnique({ where: { id: me.id }, select: { city: true } });

  return (
    <div className="py-8">
      <h1 className="text-3xl font-black tracking-tight">{t("bomTitle")}</h1>
      <p className="mt-2 max-w-3xl text-slate-600">{t("bomIntro")}</p>
      {blocked && <p role="status" className="mt-4 max-w-3xl rounded border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">{blocked}</p>}
      <BomWizard
        currency={await getDisplayCurrency()}
        canOrder={!blocked}
        defaults={{ shipCity: last?.shipCity ?? user?.city ?? "", shipRegion: last?.shipRegion ?? "" }}
      />
    </div>
  );
}
