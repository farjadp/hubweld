import Link from "next/link";
import { notFound } from "next/navigation";
import { getServerSession } from "next-auth";
import { BadgeCheck, Globe, Linkedin, MapPin, Youtube } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatAmount } from "@/lib/money";
import { asCurrency } from "@/lib/currency";
import { completedOrderCounts } from "@/lib/requests";
import { COMPANY_TYPE_LABEL, splitList } from "@/lib/supplier-profile";

export const dynamic = "force-dynamic";

async function load(id: string) {
  return prisma.supplierProfile.findUnique({
    where: { id },
    include: { user: { select: { id: true, name: true, city: true, banned: true } } },
  });
}

export async function generateMetadata({ params }: { params: { id: string } }) {
  const p = await load(params.id);
  return { title: p?.approved ? `${p.businessName || p.user.name} · Supplier` : "Supplier" };
}

/** A supplier's public profile: who they are, what they carry, and their live catalogue. */
export default async function SupplierPage({ params }: { params: { id: string } }) {
  const p = await load(params.id);
  if (!p || p.user.banned) notFound();
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  const own = me?.id === p.userId;
  // Unverified suppliers are not public; the supplier and admins can preview.
  if (!p.approved && !own && me?.role !== "ADMIN") notFound();

  const productWhere = { status: "ACTIVE", ...(p.organizationId ? { organizationId: p.organizationId } : { supplierId: p.userId }) };
  const [products, productCount, counts] = await Promise.all([
    prisma.product.findMany({ where: productWhere, orderBy: [{ featured: "desc" }, { createdAt: "desc" }], take: 12, select: { id: true, slug: true, name: true, priceCents: true, currency: true, imageUrl: true } }),
    prisma.product.count({ where: productWhere }),
    completedOrderCounts(prisma, [p.userId]),
  ]);
  const name = p.businessName || p.user.name;
  const brands = splitList(p.brands);
  const markets = splitList(p.markets);
  const certs = splitList(p.certifications);
  const facts = [
    p.companyType && COMPANY_TYPE_LABEL[p.companyType as keyof typeof COMPANY_TYPE_LABEL],
    p.yearFounded && `Since ${p.yearFounded}`,
    p.employees && `${p.employees} employees`,
    `${counts[p.userId] ?? 0} completed order${counts[p.userId] === 1 ? "" : "s"} on HubWeld`,
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-6 py-6">
      {!p.approved && (
        <p className="rounded-sm border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Preview: this profile becomes public once HubWeld verifies the supplier.
        </p>
      )}
      <header className="card">
        <div className="flex flex-wrap items-start gap-4">
          {p.logoUrl && <img src={p.logoUrl} alt="" className="h-16 w-16 rounded-sm border border-slate-200 object-contain" />}
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-black tracking-tight">{name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
              {p.approved && <span className="inline-flex items-center gap-1 font-semibold text-green-700"><BadgeCheck size={14} /> Verified supplier</span>}
              {p.user.city && <span className="inline-flex items-center gap-1"><MapPin size={14} /> {p.user.city}</span>}
              {facts.map((f) => <span key={f}>{f}</span>)}
            </div>
          </div>
          <div className="flex gap-3 text-slate-500">
            {p.website && /^https?:\/\//.test(p.website) && <a href={p.website} target="_blank" rel="noopener noreferrer nofollow" aria-label="Website" className="hover:text-slate-900"><Globe size={18} /></a>}
            {p.linkedinUrl && <a href={p.linkedinUrl} target="_blank" rel="noopener noreferrer nofollow" aria-label="LinkedIn" className="hover:text-slate-900"><Linkedin size={18} /></a>}
            {p.youtubeUrl && <a href={p.youtubeUrl} target="_blank" rel="noopener noreferrer nofollow" aria-label="YouTube" className="hover:text-slate-900"><Youtube size={18} /></a>}
          </div>
        </div>
        {p.description && <p className="mt-4 whitespace-pre-line text-slate-700">{p.description}</p>}
        {(brands.length > 0 || markets.length > 0 || certs.length > 0) && (
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
            {[["Brands", brands], ["Markets", markets], ["Certifications", certs]].map(([label, items]) =>
              (items as string[]).length ? (
                <div key={label as string}>
                  <dt className="font-semibold text-slate-900">{label as string}</dt>
                  <dd className="mt-1 flex flex-wrap gap-1">{(items as string[]).map((x) => <span key={x} className="badge bg-slate-100 text-slate-700">{x}</span>)}</dd>
                </div>
              ) : null
            )}
          </dl>
        )}
      </header>

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-bold">Catalogue ({productCount})</h2>
        </div>
        {products.length === 0 ? (
          <p className="text-sm text-slate-500">No products listed yet.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {products.map((x) => (
              <li key={x.id}>
                <Link href={`/shop/p/${x.slug}`} className="card block h-full p-3 hover:border-slate-400">
                  {x.imageUrl && <img loading="lazy" src={x.imageUrl} alt="" className="mb-2 aspect-square w-full rounded-sm object-cover" />}
                  <div className="line-clamp-2 text-sm font-semibold text-slate-900">{x.name}</div>
                  <div className="mt-1 font-mono text-sm">{formatAmount(x.priceCents, asCurrency(x.currency))}</div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
