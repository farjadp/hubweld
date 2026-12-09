import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { actingOrg, canSell } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { batchDto } from "@/lib/import-view";
import ImportWizard from "./ImportWizard";

export const dynamic = "force-dynamic";

export default async function ImportProductsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/supplier/products/import");
  const org = await actingOrg(session.user as any);
  if (!canSell(org)) redirect("/dashboard");
  const history = await prisma.importBatch.findMany({ where: { organizationId: org.orgId }, orderBy: { createdAt: "desc" }, take: 10 });

  return (
    <div className="max-w-5xl">
      <Link href="/dashboard/supplier/products" className="text-sm text-slate-600 hover:text-brand">← My products</Link>
      <h1 className="mt-2 text-3xl font-black tracking-tight">Import inventory</h1>
      <p className="mt-1 text-slate-600">
        Upload an .xlsx or .csv file (up to 5 MB and 5,000 rows). You see what will change before anything is saved.
      </p>
      {!org.supplierApproved && (
        <p className="mt-3 rounded-lg border border-amber-600/30 bg-amber-50 p-3 text-sm text-amber-900">
          Your company is not approved yet, so new products are saved as drafts. They go live once we approve you.
        </p>
      )}
      <ImportWizard history={history.map(batchDto)} />
    </div>
  );
}
