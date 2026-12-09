import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell } from "@/lib/org";
import { redirect } from "next/navigation";
import ProductForm from "../ProductForm";
import { getT } from "@/lib/i18n/server";
import { supplierProducts } from "@/lib/i18n/messages/supplier";

export const dynamic = "force-dynamic";

export default async function NewProductPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/supplier/products/new");
  const me = session.user as any;
  const org = await actingOrg(me);
  const t = getT(supplierProducts);
  if (!canSell(org) && me.role !== "ADMIN") redirect("/dashboard");

  const categories = await prisma.productCategory.findMany({
    where: { parentId: { not: null } },
    include: { parent: true },
    orderBy: [{ parent: { sortOrder: "asc" } }, { sortOrder: "asc" }],
  });

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-2 text-3xl font-black tracking-tight">{t("newTitle")}</h1>
      <p className="mb-6 text-slate-600">{t("newIntro")}</p>
      <ProductForm
        mode="create"
        categories={categories.map((c) => ({ id: c.id, name: `${c.parent?.name} → ${c.name}` }))}
      />
    </div>
  );
}
