import { asCurrency } from "@/lib/currency";
import { prisma } from "@/lib/prisma";
import { conditionText, leadTimeText } from "@/components/PartMeta";
import { getT } from "@/lib/i18n/server";
import { shop } from "@/lib/i18n/messages/shop";
import { notFound } from "next/navigation";
import Link from "next/link";
import { formatAmount, formatCents } from "@/lib/money";
import { getDisplayCurrency } from "@/lib/currency.server";
import { BASE_CURRENCY } from "@/lib/currency";
import AddToCartButton from "./AddToCartButton";
import RequestQuoteForm from "./RequestQuoteForm";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { actingOrg, hasScope } from "@/lib/org";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const p = await prisma.product.findUnique({ where: { slug: params.slug } });
  if (!p) return { title: (await getT(shop))("productMeta") };
  return {
    title: `${p.name} — ${p.brand}`,
    description: p.description.slice(0, 160),
    openGraph: { images: p.imageUrl ? [p.imageUrl] : [] },
  };
}

export default async function ProductPage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const currency = await getDisplayCurrency();
  const t = await getT(shop);
  const p = await prisma.product.findUnique({
    where: { slug: params.slug },
    include: { supplier: { include: { supplierProfile: true } }, category: { include: { parent: true } } },
  });
  if (!p || p.status !== "ACTIVE") notFound();

  // "Request a quote" for buyers; hidden from the seller's own team and from
  // members without the Buy permission. Signed-out visitors get a sign-in prompt.
  const session = await getServerSession(authOptions);
  const viewer = session?.user as { id: string; role: string; city?: string | null } | undefined;
  const buyerOrg = viewer && viewer.role !== "WELDER" ? await actingOrg(viewer) : null;
  const showQuote = !viewer || (!!buyerOrg && hasScope(buyerOrg, "BUY") && buyerOrg.orgId !== p.organizationId);
  const viewerCity = viewer ? (await prisma.user.findUnique({ where: { id: viewer.id }, select: { city: true } }))?.city ?? "" : "";

  const related = await prisma.product.findMany({
    where: { categoryId: p.categoryId, status: "ACTIVE", NOT: { id: p.id } },
    take: 4,
  });

  const specs: Array<[string, React.ReactNode]> = [];
  if (p.partNumber) specs.push([t("specPartNumber"), <span key="pn" className="font-mono">{p.partNumber}</span>]);
  if (p.altPartNumbers) specs.push([t("specAltPartNumbers"), <span key="alt" className="font-mono">{p.altPartNumbers}</span>]);
  specs.push([t("specCondition"), conditionText(p.condition, t)]);
  if (p.warrantyMonths > 0) specs.push([t("specWarranty"), t("months", { n: p.warrantyMonths })]);
  if (p.weightGrams) specs.push([t("specWeight"), p.weightGrams >= 1000 ? t("weightKg", { n: p.weightGrams / 1000 }) : t("weightG", { n: p.weightGrams })]);
  if (p.countryOfOrigin) specs.push([t("specOrigin"), p.countryOfOrigin]);
  if (p.gtin) specs.push(["GTIN", <span key="gtin" className="font-mono">{p.gtin}</span>]);
  if (p.datasheetUrl) specs.push([t("specDatasheet"), <a key="ds" href={p.datasheetUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-brand hover:underline">{t("openDatasheet")}</a>]);

  const productLd = {
    "@context": "https://schema.org/",
    "@type": "Product",
    name: p.name,
    image: p.imageUrl ? [p.imageUrl] : [],
    description: p.description,
    sku: p.sku,
    ...(p.partNumber ? { mpn: p.partNumber } : {}),
    ...(p.gtin ? { gtin: p.gtin } : {}),
    itemCondition: p.condition === "NEW" ? "https://schema.org/NewCondition" : p.condition === "REFURBISHED" ? "https://schema.org/RefurbishedCondition" : p.condition.startsWith("NEW") ? "https://schema.org/NewCondition" : "https://schema.org/UsedCondition",
    brand: { "@type": "Brand", name: p.brand },
    offers: {
      "@type": "Offer",
      // The listing currency, never the viewer's display choice.
      priceCurrency: asCurrency(p.currency),
      price: (p.priceCents / 100).toFixed(2),
      availability: p.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/PreOrder",
    },
  };

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(productLd) }} />
      <nav className="mb-4 text-xs text-slate-500">
        <Link href="/shop" className="hover:text-slate-900">{t("shop")}</Link>
        {p.category.parent && <> / <Link href={`/shop/c/${p.category.parent.slug}`} className="hover:text-slate-900">{p.category.parent.name}</Link></>}
        {" / "}<Link href={`/shop/c/${p.category.slug}`} className="hover:text-slate-900">{p.category.name}</Link>
      </nav>

      <div className="grid gap-8 md:grid-cols-[1.1fr_1fr]">
        <div className="card aspect-square overflow-hidden p-0">
          {p.imageUrl ? <img loading="lazy" decoding="async" src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-slate-400">{t("noImage")}</div>}
        </div>
        <div>
          <div className="text-sm uppercase tracking-wide text-slate-500">{p.brand}</div>
          <h1 className="mt-1 text-3xl font-black tracking-tight">{p.name}</h1>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
            {p.partNumber && <span>{t("partNo")} <span className="font-mono font-semibold text-slate-900">{p.partNumber}</span></span>}
            {p.sku && <span>SKU <span className="font-mono">{p.sku}</span></span>}
            {p.condition !== "NEW" && <span className="badge bg-amber-100 text-amber-800">{conditionText(p.condition, t)}</span>}
          </div>
          {/* The listing currency is what the seller set; anything else is an indicative conversion. */}
          <div className="mt-6 text-4xl font-black text-slate-900">
            {formatAmount(p.priceCents, asCurrency(p.currency))} <span className="text-base font-bold text-slate-500">{asCurrency(p.currency)}</span>
          </div>
          {currency !== asCurrency(p.currency) && (
            <div className="mt-1.5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
              ≈ {formatCents(p.priceCents, currency, asCurrency(p.currency))} {currency} · {t("indicative")}
            </div>
          )}
          {asCurrency(p.currency) !== BASE_CURRENCY && (
            <div className="mt-1 text-xs text-slate-500">{t("invoicedIn", { currency: BASE_CURRENCY })}</div>
          )}
          <div className="mt-1 text-sm text-slate-600">
            {p.stock > 0
              ? `${t("inStockCount", { n: p.stock })} · ${leadTimeText(p.leadTimeDays, t)}${p.supplier.city ? ` ${t("fromCity", { city: p.supplier.city })}` : ""}`
              : t("backorderAvailable")}
            {p.warrantyMonths > 0 && <> · {t("monthWarranty", { n: p.warrantyMonths })}</>}
          </div>

          <div className="mt-6 space-y-2">
            <AddToCartButton productId={p.id} maxStock={p.stock} />
            {showQuote && <RequestQuoteForm productId={p.id} signedIn={!!viewer} defaultCity={viewerCity} defaultRegion="" />}
          </div>

          <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-100 p-4 text-sm">
            <div className="text-slate-600">{t("soldBy")}</div>
            <div className="mt-1 font-bold">
              {p.supplier.supplierProfile?.approved ? (
                <Link href={`/suppliers/${p.supplier.supplierProfile.id}`} className="hover:underline">{p.supplier.supplierProfile.businessName || p.supplier.name}</Link>
              ) : (
                p.supplier.supplierProfile?.businessName || p.supplier.name
              )}
            </div>
            {p.supplier.supplierProfile?.approved && <span className="badge mt-1 border border-emerald-600/30 bg-emerald-600/10 text-emerald-700">{t("verifiedSupplierBadge")}</span>}
            {p.supplier.supplierProfile?.description && <p className="mt-2 text-slate-700">{p.supplier.supplierProfile.description}</p>}
          </div>
        </div>
      </div>

      <section className="mt-10 grid gap-8 md:grid-cols-[1.1fr_1fr]">
        <div>
          <h2 className="mb-2 font-bold">{t("description")}</h2>
          <p className="whitespace-pre-line text-slate-700">{p.description}</p>
          {specs.length > 0 && (
            <>
              <h2 className="mb-2 mt-6 font-bold">{t("partDetails")}</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
                {specs.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-slate-500">{k}</dt>
                    <dd className="text-slate-900">{v}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>
        <div className="card">
          <h3 className="mb-3 font-bold">{t("b2bBenefits")}</h3>
          <ul className="space-y-2 text-sm text-slate-700">
            <li>{t("benefitShipping")}</li>
            <li>{t("benefitNet30")}</li>
            <li>{t("benefitVolume")}</li>
            <li>{t("benefitFulfillment")}</li>
          </ul>
        </div>
      </section>

      {related.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-3 font-bold">{t("related")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {related.map((r) => (
              <Link key={r.id} href={`/shop/p/${r.slug}`} className="card group flex flex-col overflow-hidden p-0 transition hover:border-brand/40">
                <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">{r.imageUrl && <img loading="lazy" decoding="async" src={r.imageUrl} alt={r.name} className="h-full w-full object-cover transition group-hover:scale-105" />}</div>
                <div className="flex flex-1 flex-col gap-1 p-4">
                  <h3 className="line-clamp-2 text-sm font-bold leading-tight">{r.name}</h3>
                  <div className="mt-auto pt-2 font-black text-slate-900">{formatCents(r.priceCents, currency, asCurrency(r.currency))}</div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
