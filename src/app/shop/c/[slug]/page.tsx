import { asCurrency } from "@/lib/currency";
import { prisma } from "@/lib/prisma";
import { CardPartLine, cardAvailability } from "@/components/PartMeta";
import { notFound } from "next/navigation";
import Link from "next/link";
import { formatCents } from "@/lib/money";
import { getDisplayCurrency } from "@/lib/currency.server";
import { ShopSidebar } from "../../ShopSidebar";
import { Pagination, parsePage } from "@/components/Pagination";
import { getT } from "@/lib/i18n/server";
import { shop } from "@/lib/i18n/messages/shop";

const PAGE_SIZE = 48;

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const cat = await prisma.productCategory.findUnique({ where: { slug: params.slug } });
  const t = await getT(shop);
  if (!cat) return { title: t("categoryMeta") };
  return { title: t("categoryMetaTitle", { name: cat.name }), description: t("categoryMetaDescription", { name: cat.name }) };
}

export default async function CategoryPage(props: { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> }) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams]);
  const currency = await getDisplayCurrency();
  const t = await getT(shop);
  const cat = await prisma.productCategory.findUnique({
    where: { slug: params.slug },
    include: { children: true, parent: true },
  });
  if (!cat) notFound();

  const childIds = cat.children.map((c) => c.id);
  const where = { status: "ACTIVE", categoryId: { in: [cat.id, ...childIds] } };

  const total = await prisma.product.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = parsePage(searchParams.page, pageCount);

  const products = await prisma.product.findMany({
    where,
    include: { supplier: true, category: true },
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  const categories = await prisma.productCategory.findMany({ where: { parentId: null }, include: { children: true }, orderBy: { sortOrder: "asc" } });

  return (
    <div className="grid gap-6 md:grid-cols-[240px_1fr]">
      <ShopSidebar categories={categories} activeSlug={cat.slug} />
      <section>
        <nav className="mb-2 text-xs text-slate-500">
          <Link href="/shop" className="hover:text-slate-900">{t("shop")}</Link>
          {cat.parent && <> / <Link href={`/shop/c/${cat.parent.slug}`} className="hover:text-slate-900">{cat.parent.name}</Link></>}
          {" / "}<span className="text-slate-900">{cat.name}</span>
        </nav>
        <h1 className="mb-1 text-3xl font-black tracking-tight">{cat.name}</h1>
        <p className="mb-6 text-slate-600">
          {t("productCount", { n: total })}
          {pageCount > 1 && <span className="text-slate-500"> · {t("pageOf", { page, pages: pageCount })}</span>}
        </p>
        {products.length === 0 ? (
          <div className="card text-center text-slate-600">{t("noProductsInCategory")}</div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((p) => (
              <Link key={p.id} href={`/shop/p/${p.slug}`} className="card group flex flex-col overflow-hidden p-0 transition hover:border-brand/40">
                <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                  {p.imageUrl ? <img loading="lazy" decoding="async" src={p.imageUrl} alt={p.name} className="h-full w-full object-cover transition group-hover:scale-105" /> : null}
                </div>
                <div className="flex flex-1 flex-col gap-1 p-4">
                  <div className="text-xs uppercase tracking-wide text-slate-500">{p.brand}</div>
                  <h3 className="line-clamp-2 font-bold leading-tight">{p.name}</h3>
                  <CardPartLine p={p} t={t} />
                  <div className="mt-auto flex items-end justify-between pt-2">
                    <span className="text-lg font-black text-slate-900">{formatCents(p.priceCents, currency, asCurrency(p.currency))}</span>
                    <span className="text-xs text-slate-500">{cardAvailability(p, t)}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
        <Pagination page={page} pageCount={pageCount} basePath={`/shop/c/${cat.slug}`} />
      </section>
    </div>
  );
}
