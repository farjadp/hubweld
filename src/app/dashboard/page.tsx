import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell } from "@/lib/org";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDollars } from "@/lib/money";
import { getT } from "@/lib/i18n/server";
import { dashboard } from "@/lib/i18n/messages/dashboard";

type DashKey = keyof typeof dashboard.en;

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard");
  const me = session.user;
  const t = await getT(dashboard);
  const label = (prefix: "jobStatus_" | "bidStatus_", s: string) => (`${prefix}${s}` in dashboard.en ? t(`${prefix}${s}` as DashKey) : s);

  if (me.role === "CUSTOMER") {
    const jobs = await prisma.job.findMany({ where: { customerId: me.id }, include: { _count: { select: { bids: true } } }, orderBy: { createdAt: "desc" } });
    // A customer invited into a supplier company also sells for it.
    const org = await actingOrg(me);
    return (
      <Wrapper title={t("welcome", { name: me.name ?? "" })} subtitle={t("customerSubtitle")}>
        <div className="mb-4 flex justify-end gap-2">
          {canSell(org) && <Link href="/dashboard/supplier" className="btn-secondary">{t("supplierDashboardLink", { org: org.name })}</Link>}
          <Link href="/jobs/new" className="btn-primary">{t("postJob")}</Link>
        </div>
        <Stats items={[[t("activeJobs"), jobs.filter((j) => j.status !== "COMPLETED" && j.status !== "CANCELLED").length], [t("totalBids"), jobs.reduce((a, j) => a + j._count.bids, 0)], [t("completed"), jobs.filter((j) => j.status === "COMPLETED").length]]} />
        <h3 className="mt-8 mb-2 font-bold">{t("myJobs")}</h3>
        {jobs.length === 0 ? <p className="text-slate-600">{t("noJobs")}</p> : (
          <ul className="grid gap-3">{jobs.map((j) => (
            <li key={j.id} className="card flex items-center justify-between">
              <div><Link href={`/jobs/${j.id}`} className="font-bold hover:text-brand">{j.title}</Link><div className="text-xs text-slate-600">{j.city} · {j.category} · {t("bidsCount", { n: j._count.bids })}</div></div>
              <span className="badge bg-slate-100">{label("jobStatus_", j.status)}</span>
            </li>
          ))}</ul>
        )}
      </Wrapper>
    );
  }

  if (me.role === "WELDER") {
    const [bids, profile] = await Promise.all([
      prisma.bid.findMany({ where: { welderId: me.id }, include: { job: true }, orderBy: { createdAt: "desc" } }),
      prisma.welderProfile.findUnique({ where: { userId: me.id } }),
    ]);
    const activeJobs = bids.filter((b) => b.status === "ACCEPTED" && (b.job.status === "ASSIGNED" || b.job.status === "IN_PROGRESS"));
    const completedJobs = bids.filter((b) => b.status === "ACCEPTED" && b.job.status === "COMPLETED");
    const pendingBids = bids.filter((b) => b.status === "PENDING");

    const statusColor: Record<string, string> = {
      ASSIGNED: "bg-amber-600/20 text-amber-700",
      IN_PROGRESS: "bg-violet-600/15 text-violet-700",
      COMPLETED: "bg-green-600/20 text-green-700",
      PENDING: "bg-slate-100 text-slate-600",
      REJECTED: "bg-red-900/20 text-brand/60",
    };

    return (
      <Wrapper title={t("welcome", { name: me.name ?? "" })} subtitle={t("welderSubtitle")}>
        <div className="mb-4 flex flex-wrap justify-between gap-2">
          <Link href="/jobs" className="btn-secondary">{t("browseJobs")}</Link>
          <Link href="/dashboard/profile" className="btn-primary">{profile?.approved ? t("editProfile") : t("completeProfile")}</Link>
        </div>

        {!profile?.approved && (
          <div className="mb-4 rounded-xl border border-amber-600/30 bg-amber-600/10 p-4 text-sm text-amber-800">
            {t("completeProfileWarning")}
          </div>
        )}

        <Stats items={[
          [t("activeJobs"), activeJobs.length],
          [t("pendingBids"), pendingBids.length],
          [t("completed"), completedJobs.length],
        ]} />

        {/* Active / In-progress jobs */}
        {activeJobs.length > 0 && (
          <>
            <h3 className="mt-8 mb-2 font-bold">{t("activeJobsHeading")}</h3>
            <ul className="grid gap-3">
              {activeJobs.map((b) => (
                <li key={b.id} className="card flex items-center justify-between border-violet-600/20">
                  <div>
                    <Link href={`/jobs/${b.jobId}`} className="font-bold hover:text-brand">{b.job.title}</Link>
                    <div className="text-xs text-slate-600">{b.job.city} · {formatDollars(b.amount)}</div>
                  </div>
                  <span className={`badge ${statusColor[b.job.status] ?? "bg-slate-100"}`}>{label("jobStatus_", b.job.status)}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {/* Pending bids */}
        <h3 className="mt-8 mb-2 font-bold">{t("myBids")}</h3>
        {bids.length === 0 ? <p className="text-slate-600">{t("noBids")}</p> : (
          <ul className="grid gap-3">
            {bids.filter((b) => b.status !== "ACCEPTED" || !["ASSIGNED","IN_PROGRESS","COMPLETED"].includes(b.job.status)).map((b) => (
              <li key={b.id} className="card flex items-center justify-between">
                <div>
                  <Link href={`/jobs/${b.jobId}`} className="font-bold hover:text-brand">{b.job.title}</Link>
                  <div className="text-xs text-slate-600">{b.job.city} · {formatDollars(b.amount)}</div>
                </div>
                <span className={`badge ${statusColor[b.status] ?? "bg-slate-100"}`}>{label("bidStatus_", b.status)}</span>
              </li>
            ))}
          </ul>
        )}
      </Wrapper>
    );
  }

  if (me.role === "SUPPLIER") redirect("/dashboard/supplier");

  // ADMIN
  redirect("/admin");
}

function Wrapper({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div>
      <h1 className="text-3xl font-black tracking-tight">{title}</h1>
      <p className="mb-6 text-slate-600">{subtitle}</p>
      {children}
    </div>
  );
}
function Stats({ items }: { items: [string, number][] }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {items.map(([l, v]) => <div key={l} className="card"><div className="text-3xl font-black">{v}</div><div className="text-sm text-slate-600">{l}</div></div>)}
    </div>
  );
}
