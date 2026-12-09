import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, AWAITING_SELLER_APPROVAL, canSell } from "@/lib/org";
import LotForm from "./LotForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "List surplus | HubWeld" };

export default async function NewLotPage() {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/auctions/new");
  const org = await actingOrg(me);
  if (!canSell(org)) redirect("/auctions");
  const products = org.supplierApproved
    ? await prisma.product.findMany({
        where: { organizationId: org.orgId, stock: { gt: 0 } },
        select: { id: true, name: true, partNumber: true, stock: true },
        orderBy: { name: "asc" },
        take: 500,
      })
    : [];
  return (
    <div className="mx-auto max-w-4xl py-8">
      <h1 className="text-3xl font-black tracking-tight">List surplus</h1>
      <p className="mt-2 text-slate-600">
        Sell stock you want gone as one lot. Buyers send sealed bids until the close; then you pick one, or none.
        Items linked to your catalogue are taken out of shop stock while the lot runs and come back if it does not sell.
      </p>
      {org.supplierApproved ? (
        <LotForm products={products} />
      ) : (
        <p role="status" className="mt-6 rounded border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">{AWAITING_SELLER_APPROVAL}</p>
      )}
    </div>
  );
}
