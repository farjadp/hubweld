import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { actingOrg, isManager } from "@/lib/org";
import { listInvitations, listMembers, myOrganizations } from "@/lib/org-team";
import TeamManager from "./TeamManager";

export const dynamic = "force-dynamic";
export const metadata = { title: "Team" };

/** The acting organization's team: members, their roles and scopes, and invitations. */
export default async function TeamPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/team");
  const me = session.user as { id: string; role: string };
  if (me.role === "WELDER") redirect("/dashboard");

  const org = await actingOrg(me);
  const manager = isManager(org);
  const [members, invitations, organizations] = await Promise.all([
    listMembers(org),
    manager ? listInvitations(org) : Promise.resolve([]),
    myOrganizations(me.id),
  ]);

  return (
    <div className="mx-auto max-w-3xl py-10">
      <span className="section-label">Company</span>
      <h1 className="mt-3 font-display text-4xl font-bold uppercase tracking-tight">{org.name}</h1>
      <p className="mt-2 text-slate-600">
        Everyone here buys and sells for {org.name} with their own sign-in. Products, orders, quotes and payouts belong to the
        company, so the team sees the same ones.
      </p>
      <div className="seam my-6" aria-hidden />
      <TeamManager
        org={{ id: org.orgId, name: org.name, role: org.role, isSupplier: org.isSupplier }}
        canManage={manager}
        members={members}
        invitations={invitations}
        organizations={organizations}
      />
    </div>
  );
}
