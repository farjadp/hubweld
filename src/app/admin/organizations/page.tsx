import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { buyerApprovalSince } from "@/lib/org";
import { findOrganizations, pendingOrganizations } from "@/lib/org-approval";
import OrgDecision from "./OrgDecision";

export const dynamic = "force-dynamic";
export const metadata = { title: "Organizations" };

/** The approval queue: companies waiting to buy or sell, and recent decisions. */
export default async function AdminOrganizationsPage(props: { searchParams: Promise<{ q?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await getServerSession(authOptions);
  const me = session?.user as { role?: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/admin/organizations");
  if (me.role !== "ADMIN") redirect("/dashboard");

  const q = searchParams.q?.trim() ?? "";
  const [pending, others] = await Promise.all([pendingOrganizations(), findOrganizations(q)]);
  const since = buyerApprovalSince();

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-3xl font-black tracking-tight text-slate-900">Organizations</h1>
        <p className="mt-1 text-sm text-slate-500">
          Approve companies to buy and to sell.{" "}
          {since
            ? `Buyer approval applies to accounts created since ${since.toLocaleDateString("en-CA")}.`
            : "Buyer approval is not switched on yet (BUYER_APPROVAL_SINCE is unset), so every company can buy."}
        </p>
      </div>

      <section>
        <h2 className="mb-3 font-bold text-slate-900">Waiting for a decision ({pending.length})</h2>
        {pending.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600">Nothing waiting.</p>
        ) : (
          <ul className="grid gap-2">
            {pending.map((o) => (
              <OrgDecision key={o.id} org={o} />
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold text-slate-900">{q ? `Matching “${q}”` : "Refused and recently changed"}</h2>
          <form className="flex gap-2" action="/admin/organizations">
            <label htmlFor="org-q" className="sr-only">Search organizations</label>
            <input id="org-q" name="q" defaultValue={q} placeholder="Name or member email" className="input py-1 text-sm" />
            <button className="btn-secondary text-sm">Search</button>
          </form>
        </div>
        {others.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600">No organizations.</p>
        ) : (
          <ul className="grid gap-2">
            {others.map((o) => (
              <OrgDecision key={o.id} org={o} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
