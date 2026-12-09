import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { shop } from "@/lib/i18n/messages/shop";

type Cat = { id: string; slug: string; name: string; children: { id: string; slug: string; name: string }[] };

export async function ShopSidebar({ categories, activeSlug }: { categories: Cat[]; activeSlug?: string }) {
  const t = await getT(shop);
  return (
    <aside className="card sticky top-24 h-fit">
      <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-600">{t("shopByCategory")}</h3>
      <ul className="space-y-3 text-sm">
        {categories.map((c) => (
          <li key={c.id}>
            <Link href={`/shop/c/${c.slug}`} className={`block font-bold ${activeSlug === c.slug ? "text-brand" : "hover:text-brand"}`}>{c.name}</Link>
            <ul className="mt-1 space-y-1 border-s border-slate-200 ps-3 text-slate-600">
              {c.children.map((ch) => (
                <li key={ch.id}>
                  <Link href={`/shop/c/${ch.slug}`} className={`block hover:text-slate-900 ${activeSlug === ch.slug ? "text-brand" : ""}`}>{ch.name}</Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </aside>
  );
}
