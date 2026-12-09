import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell } from "@/lib/org";
import { redirect } from "next/navigation";
import Link from "next/link";
import { formatCents } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function SupplierProductsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/supplier/products");
  const me = session.user as any;
  const org = await actingOrg(me);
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
          <h1 className="text-3xl font-black tracking-tight">My products</h1>
          <p className="text-slate-600">{products.length} listings</p>
        </div>
        <div className="flex gap-2">
          <Link href="/dashboard/supplier/products/import" className="btn-secondary">Import from Excel</Link>
          <Link href="/dashboard/supplier/products/new" className="btn-primary">+ New product</Link>
        </div>
      </div>
      {products.length === 0 ? (
        <div className="card text-center">
          <p className="text-slate-700">You haven't listed any products yet.</p>
          <Link href="/dashboard/supplier/products/new" className="btn-primary mt-4 inline-block">List your first product</Link>
        </div>
      ) : (
        <ul className="grid gap-2">
          {products.map((p) => (
            <li key={p.id} className="card flex items-center gap-4">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100">{p.imageUrl && <img loading="lazy" decoding="async" src={p.imageUrl} alt="" className="h-full w-full object-cover" />}</div>
              <div className="flex-1 min-w-0">
                <Link href={`/shop/p/${p.slug}`} className="font-bold hover:text-brand line-clamp-1">{p.name}</Link>
                <div className="text-xs text-slate-600">{p.category.name}{p.partNumber && <> · PN {p.partNumber}</>} · SKU {p.sku} · Stock {p.stock}</div>
              </div>
              <div className="text-right">
                <div className="font-black">{formatCents(p.priceCents)}</div>
                <div className="text-xs"><span className={`badge ${p.status === "ACTIVE" ? "border border-emerald-600/30 bg-emerald-600/10 text-emerald-700" : "bg-slate-100"}`}>{p.status}</span></div>
              </div>
              <Link href={`/dashboard/supplier/products/${p.id}/edit`} className="btn-secondary text-xs">Edit</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
