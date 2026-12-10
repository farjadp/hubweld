import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell } from "@/lib/org";
import { redirect } from "next/navigation";
import Link from "next/link";
import { formatCents } from "@/lib/money";
import { getT } from "@/lib/i18n/server";
import { supplierProducts } from "@/lib/i18n/messages/supplier";
import { common } from "@/lib/i18n/messages/common";

type ProdKey = keyof typeof supplierProducts.en;

export const dynamic = "force-dynamic";

export default async function SupplierProductsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/supplier/products");
  const me = session.user;
  const org = await actingOrg(me);
  const t = await getT(supplierProducts);
  const tc = await getT(common);
  const statusLabel = (s: string) => (`productStatus_${s}` in supplierProducts.en ? t(`productStatus_${s}` as ProdKey) : s);
  if (!canSell(org) && me.role !== "ADMIN") redirect("/dashboard");

  const products = await prisma.product.findMany({
    where: { organizationId: org.orgId },
    include: { category: true },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-black tracking-tight">{t("title")}</h1>
          <p className="text-slate-600">{t("listingsCount", { n: products.length })}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/dashboard/supplier/products/import" className="btn-secondary">{t("importExcel")}</Link>
          <Link href="/dashboard/supplier/products/new" className="btn-primary">{t("newProduct")}</Link>
        </div>
      </div>
      {products.length === 0 ? (
        <div className="card text-center">
          <p className="text-slate-700">{t("empty")}</p>
          <Link href="/dashboard/supplier/products/new" className="btn-primary mt-4 inline-block">{t("listFirst")}</Link>
        </div>
      ) : (
        <ul className="grid gap-2">
          {products.map((p) => (
            <li key={p.id} className="card flex items-center gap-4">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100">{p.imageUrl && <img loading="lazy" decoding="async" src={p.imageUrl} alt="" className="h-full w-full object-cover" />}</div>
              <div className="flex-1 min-w-0">
                <Link href={`/shop/p/${p.slug}`} className="font-bold hover:text-brand line-clamp-1">{p.name}</Link>
                <div className="text-xs text-slate-600">{p.category.name}{p.partNumber && <> · {t("pn", { pn: p.partNumber })}</>} · {t("sku", { sku: p.sku })} · {t("stockN", { n: p.stock })}</div>
              </div>
              <div className="text-end">
                <div className="font-black">{formatCents(p.priceCents)}</div>
                <div className="text-xs"><span className={`badge ${p.status === "ACTIVE" ? "border border-emerald-600/30 bg-emerald-600/10 text-emerald-700" : "bg-slate-100"}`}>{statusLabel(p.status)}</span></div>
              </div>
              <Link href={`/dashboard/supplier/products/${p.id}/edit`} className="btn-secondary text-xs">{tc("edit")}</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
