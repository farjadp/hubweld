import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buysFor } from "@/lib/org";
import { canEdit, type Condition, MAX_BOM_REQUEST_ITEMS, MAX_ITEMS } from "@/lib/requests";
import RequestForm from "../../RequestForm";
import type { RequestFormValues } from "../../form-values";
import { dateInputValue } from "../../format";
import { getT } from "@/lib/i18n/server";
import { requestForm } from "@/lib/i18n/messages/requests-form";

export const dynamic = "force-dynamic";

/** Edit a request. Only the buying company's buyers, and only until the first quote arrives. */
export default async function EditRequestPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string } | undefined;
  if (!me) redirect(`/login?callbackUrl=/requests/${params.id}/edit`);
  const r = await prisma.request.findUnique({
    where: { id: params.id },
    include: { items: { orderBy: { sortOrder: "asc" } }, _count: { select: { quotes: { where: { status: { not: "WITHDRAWN" } } } } } },
  });
  if (!r || !(await buysFor(me, r.buyerOrgId))) notFound();
  if (!canEdit(r, r._count.quotes)) redirect(`/requests/${r.id}`);

  let photos: string[] = [];
  try {
    photos = JSON.parse(r.photosJson);
  } catch {
    /* keep empty */
  }
  const initial: RequestFormValues = {
    title: r.title,
    description: r.description,
    neededBy: r.neededBy ? r.neededBy.toISOString().slice(0, 10) : "",
    shipCity: r.shipCity,
    shipRegion: r.shipRegion,
    shipCountry: r.shipCountry,
    targetPrice: r.targetPriceDollars ? String(r.targetPriceDollars) : "",
    targetPricePublic: r.targetPricePublic,
    acceptSubstitute: r.acceptSubstitute,
    incoterm: r.incoterm as RequestFormValues["incoterm"],
    photos,
    closesOn: dateInputValue(r.closesAt),
    items: r.items.map((i) => ({
      description: i.description,
      brand: i.brand,
      partNumber: i.partNumber,
      quantity: String(i.quantity),
      conditions: i.conditions.split(",").filter(Boolean) as Condition[],
      productId: i.productId,
    })),
  };

  const t = await getT(requestForm);
  return (
    <div className="mx-auto max-w-3xl py-8">
      <Link href={`/requests/${r.id}`} className="text-sm text-slate-500 hover:text-slate-900">{t("backToRequest")}</Link>
      <h1 className="mb-6 mt-2 text-3xl font-black tracking-tight">{t("editTitle")}</h1>
      <RequestForm initial={initial} requestId={r.id} maxItems={r.origin === "BOM" ? MAX_BOM_REQUEST_ITEMS : MAX_ITEMS} />
    </div>
  );
}
