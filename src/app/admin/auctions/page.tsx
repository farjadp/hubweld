import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatCents } from "@/lib/money";
import { effectiveStatus, STATUS_LABEL } from "@/lib/auction";

export const dynamic = "force-dynamic";

/**
 * Every lot, for moderation. ?filter=cancelled-with-bids lists lots a seller
 * cancelled after bids came in (surplus-auction §5). Cancelling happens on the
 * lot page, where admins get the seller's controls.
 */
export default async function AdminAuctionsPage(props: { searchParams: Promise<{ filter?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await getServerSession(authOptions);
  const me = session?.user as { role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/admin/auctions");
  if (me.role !== "ADMIN") redirect("/dashboard");
  const flagged = searchParams.filter === "cancelled-with-bids";
  const now = new Date();
  const lots = await prisma.auction.findMany({
    where: flagged ? { status: "CANCELLED", bids: { some: {} } } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { sellerOrg: { select: { name: true } }, _count: { select: { items: true, bids: true } } },
  });
  return (
    <div className="p-8">
      <h1 className="text-2xl font-black">Auctions</h1>
      <div className="mt-4 flex gap-4 text-sm">
        <Link href="/admin/auctions" className={flagged ? "text-slate-500" : "font-bold"}>All</Link>
        <Link href="/admin/auctions?filter=cancelled-with-bids" className={flagged ? "font-bold" : "text-slate-500"}>Cancelled with bids</Link>
      </div>
      <table className="mt-6 w-full text-sm">
        <thead className="text-start text-xs uppercase tracking-wider text-slate-500">
          <tr><th className="py-2">Lot</th><th>Seller</th><th>Status</th><th className="text-end">Opening</th><th className="text-end">Bids</th><th>Closes</th></tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lots.map((a) => (
            <tr key={a.id}>
              <td className="py-2"><Link href={`/auctions/${a.id}`} className="font-semibold hover:underline">{a.title}</Link><div className="text-xs text-slate-500">{a._count.items} items{a.cancelReason ? ` · "${a.cancelReason}"` : ""}</div></td>
              <td>{a.sellerOrg.name}</td>
              <td>{STATUS_LABEL[effectiveStatus(a, now)]}</td>
              <td className="text-end">{formatCents(a.openingBidCents)}</td>
              <td className="text-end">{a._count.bids}</td>
              <td className="text-xs">{a.closesAt.toLocaleString("en-CA")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {lots.length === 0 && <p className="mt-6 text-slate-500">No lots.</p>}
    </div>
  );
}
