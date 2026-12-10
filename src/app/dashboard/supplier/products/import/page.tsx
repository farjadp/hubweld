import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { actingOrg, canSell } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { batchDto } from "@/lib/import-view";
import ImportWizard from "./ImportWizard";
import { getT } from "@/lib/i18n/server";
import { supplierImport } from "@/lib/i18n/messages/supplier";

export const dynamic = "force-dynamic";

export default async function ImportProductsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/supplier/products/import");
  const org = await actingOrg(session.user as any);
  const t = await getT(supplierImport);
  if (!canSell(org)) redirect("/dashboard");
  const history = await prisma.importBatch.findMany({ where: { organizationId: org.orgId }, orderBy: { createdAt: "desc" }, take: 10 });

  return (
    <div className="max-w-5xl">
      <Link href="/dashboard/supplier/products" className="text-sm text-slate-600 hover:text-brand">{t("backToProducts")}</Link>
      <h1 className="mt-2 text-3xl font-black tracking-tight">{t("title")}</h1>
      <p className="mt-1 text-slate-600">
        {t("intro", { mb: 5, rows: 5000 })}
      </p>
      {!org.supplierApproved && (
        <p className="mt-3 rounded-lg border border-amber-600/30 bg-amber-50 p-3 text-sm text-amber-900">
          {t("notApproved")}
        </p>
      )}
      <ImportWizard history={history.map(batchDto)} />
    </div>
  );
}
