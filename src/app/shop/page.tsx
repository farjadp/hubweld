import { asCurrency } from "@/lib/currency";
import { prisma } from "@/lib/prisma";
import { inOrder, searchProductIds } from "@/lib/search";
import { CardPartLine, cardAvailability } from "@/components/PartMeta";
import Link from "next/link";
import { formatCents } from "@/lib/money";
import { getDisplayCurrency } from "@/lib/currency.server";
import type { Currency } from "@/lib/currency";
import { ShopSidebar } from "./ShopSidebar";
import { Pagination, parsePage } from "@/components/Pagination";
import { getT } from "@/lib/i18n/server";
import { shop } from "@/lib/i18n/messages/shop";
import { common } from "@/lib/i18n/messages/common";
import type { T } from "@/lib/i18n/translate";
import type { ShopKey } from "@/lib/i18n/messages/shop";

const PAGE_SIZE = 48;

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getT(shop);
  return { title: t("metaTitle"), description: t("metaDescription") };
}

export default async function ShopPage(props: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const searchParams = await props.searchParams;
  const currency = await getDisplayCurrency();
  const t = await getT(shop);
  const tc = await getT(common);
  const q = searchParams.q?.trim() || "";

  const where = { status: "ACTIVE" };
  const orderBy = [{ featured: "desc" as const }, { createdAt: "desc" as const }];

  const [categories, featured, found] = await Promise.all([
    prisma.productCategory.findMany({ where: { parentId: null }, include: { children: true }, orderBy: { sortOrder: "asc" } }),
    prisma.product.findMany({ where: { featured: true, status: "ACTIVE" }, take: 4, include: { supplier: true } }),
    // Part-number hits first, then name, brand, description and SKU matches.
    searchProductIds({ where, q, orderBy, pageSize: PAGE_SIZE, pageOf: (total) => parsePage(searchParams.page, Math.max(1, Math.ceil(total / PAGE_SIZE))) }),
  ]);
  const { total, page } = found;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const products = inOrder(
    found.ids,
    await prisma.product.findMany({ where: { id: { in: found.ids } }, include: { supplier: true, category: true } })
  );

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-black tracking-tight md:text-4xl">{t("heading")}</h1>
        <p className="mt-2 max-w-2xl text-slate-600">{t("lead")}</p>
        <form className="mt-4 flex gap-2" action="/shop">
          <input name="q" defaultValue={q} placeholder={t("searchPlaceholder")} className="input flex-1" />
          <button className="btn-primary" type="submit">{tc("search")}</button>
        </form>
      </div>

      {!q && featured.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 font-bold">{t("featured")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {featured.map((p) => <ProductCard key={p.id} p={p} currency={currency} t={t} />)}
          </div>
        </section>
      )}

      <div className="grid gap-6 md:grid-cols-[240px_1fr]">
        <ShopSidebar categories={categories} />
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">{q ? t("resultsFor", { q }) : t("allProducts")}</h2>
            <span className="text-sm text-slate-600">
              {t("itemCount", { n: total })}
              {pageCount > 1 && <span className="text-slate-500"> · {t("pageOf", { page, pages: pageCount })}</span>}
            </span>
          </div>
          {products.length === 0 ? (
            <div className="card text-center text-slate-600">{t("noMatches")}</div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((p) => <ProductCard key={p.id} p={p} currency={currency} t={t} />)}
              </div>
              <Pagination page={page} pageCount={pageCount} basePath="/shop" params={{ q }} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function ProductCard({ p, currency, t }: { p: any; currency: Currency; t: T<ShopKey> }) {
  return (
    <Link href={`/shop/p/${p.slug}`} className="card group flex flex-col overflow-hidden p-0 transition hover:border-brand/40">
      <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
        {p.imageUrl ? <img loading="lazy" decoding="async" src={p.imageUrl} alt={p.name} className="h-full w-full object-cover transition group-hover:scale-105" /> : <div className="grid h-full place-items-center text-slate-400">{t("noImage")}</div>}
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
  );
}
