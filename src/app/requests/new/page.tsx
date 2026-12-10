import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, hasScope } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { requestForm } from "@/lib/i18n/messages/requests-form";
import { requestsShared } from "@/lib/i18n/messages/requests-shared";
import { canPostRequest } from "@/lib/requests";
import RequestForm from "../RequestForm";
import { blankRequest } from "../form-values";

export const dynamic = "force-dynamic";

export default async function NewRequestPage() {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/requests/new");
  if (!canPostRequest(me.role)) redirect("/requests");

  const org = await actingOrg(me);
  const locale = await getLocale();
  const t = await getT(requestForm, locale);
  const ts = await getT(requestsShared, locale);
  if (!hasScope(org, "BUY") || !org.buyerApproved) {
    return (
      <div className="mx-auto max-w-3xl py-8">
        <h1 className="text-3xl font-black tracking-tight">{t("newTitle")}</h1>
        <p role="status" className="mt-6 rounded border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
          {!hasScope(org, "BUY")
            ? ts("noBuyScope", { org: org.name })
            : ts("awaitingBuyerApproval")}
        </p>
      </div>
    );
  }

  // Start from where the company last shipped to.
  const last = await prisma.order.findFirst({ where: { buyerOrgId: org.orgId }, orderBy: { createdAt: "desc" }, select: { shipCity: true, shipRegion: true } });
  const user = last ? null : await prisma.user.findUnique({ where: { id: me.id }, select: { city: true } });

  return (
    <div className="mx-auto max-w-3xl py-8">
      <h1 className="text-3xl font-black tracking-tight">{t("newTitle")}</h1>
      <p className="mb-2 mt-2 text-slate-600">{t("newIntro")}</p>
      <p className="mb-6 text-sm text-slate-600">
        {t("bomBefore")} <Link href="/requests/new/bom" className="font-semibold text-brand hover:underline">{t("bomLink")}</Link> {t("bomAfter")}
      </p>
      <RequestForm initial={blankRequest({ shipCity: last?.shipCity ?? user?.city ?? "", shipRegion: last?.shipRegion ?? "" })} />
    </div>
  );
}
