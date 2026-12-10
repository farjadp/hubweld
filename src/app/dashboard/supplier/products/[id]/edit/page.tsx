import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell, ownedBy } from "@/lib/org";
import { redirect, notFound } from "next/navigation";
import ProductForm from "../../ProductForm";
import { getT } from "@/lib/i18n/server";
import { supplierProducts } from "@/lib/i18n/messages/supplier";

export const dynamic = "force-dynamic";

export default async function EditProductPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  if (!session) redirect(`/login?callbackUrl=/dashboard/supplier/products/${params.id}/edit`);
  const me = session.user;
  const org = await actingOrg(me);
  const t = await getT(supplierProducts);
  if (!canSell(org) && me.role !== "ADMIN") redirect("/dashboard");

  const product = await prisma.product.findUnique({ where: { id: params.id } });
  if (!product) notFound();
  if (!ownedBy(org, product.organizationId) && me.role !== "ADMIN") redirect("/dashboard/supplier/products");

  const categories = await prisma.productCategory.findMany({
    where: { parentId: { not: null } },
    include: { parent: true },
    orderBy: [{ parent: { sortOrder: "asc" } }, { sortOrder: "asc" }],
  });

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-2 text-3xl font-black tracking-tight">{t("editTitle")}</h1>
      <p className="mb-6 text-slate-600">{t("editIntro")}</p>
      <ProductForm
        mode="edit"
        productId={product.id}
        categories={categories.map((c) => ({ id: c.id, name: `${c.parent?.name} → ${c.name}` }))}
        initial={{
          name: product.name, brand: product.brand, sku: product.sku, slug: product.slug,
          categoryId: product.categoryId, priceCents: product.priceCents, currency: product.currency, stock: product.stock,
          imageUrl: product.imageUrl, description: product.description, status: product.status,
          featured: product.featured,
          partNumber: product.partNumber, altPartNumbers: product.altPartNumbers, condition: product.condition,
          leadTimeDays: product.leadTimeDays, warrantyMonths: product.warrantyMonths, datasheetUrl: product.datasheetUrl,
          gtin: product.gtin, weightGrams: product.weightGrams, countryOfOrigin: product.countryOfOrigin,
        }}
      />
    </div>
  );
}
