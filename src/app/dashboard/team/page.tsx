import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { actingOrg, isManager } from "@/lib/org";
import { listInvitations, listMembers, myOrganizations } from "@/lib/org-team";
import TeamManager from "./TeamManager";
import CompanySettings from "./CompanySettings";
import { prisma } from "@/lib/prisma";
import { listAddresses, mayEditAddresses } from "@/lib/org-addresses";
import { getT } from "@/lib/i18n/server";
import { team } from "@/lib/i18n/messages/team";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return { title: (await getT(team))("metaTitle") };
}

/** The acting organization's team: members, their roles and scopes, and invitations. */
export default async function TeamPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/team");
  const me = session.user as { id: string; role: string };
  if (me.role === "WELDER") redirect("/dashboard");

  const org = await actingOrg(me);
  const t = await getT(team);
  const manager = isManager(org);
  const [members, invitations, organizations, company, addresses] = await Promise.all([
    listMembers(org),
    manager ? listInvitations(org) : Promise.resolve([]),
    myOrganizations(me.id),
    prisma.organization.findUniqueOrThrow({
      where: { id: org.orgId },
      select: { legalName: true, taxNumber: true, country: true, defaultCurrency: true, payoutCurrency: true, salesContactUserId: true },
    }),
    listAddresses(org.orgId),
  ]);

  return (
    <div className="mx-auto max-w-3xl py-10">
      <span className="section-label">{t("sectionLabel")}</span>
      <h1 className="mt-3 font-display text-4xl font-bold uppercase tracking-tight">{org.name}</h1>
      <p className="mt-2 text-slate-600">
        {t("intro", { org: org.name })}
      </p>
      <div className="seam my-6" aria-hidden />
      <TeamManager
        org={{ id: org.orgId, name: org.name, role: org.role, isSupplier: org.isSupplier }}
        canManage={manager}
        members={members}
        invitations={invitations}
        organizations={organizations}
      />
      <div className="seam my-8" aria-hidden />
      <CompanySettings
        company={company}
        addresses={addresses.map((a) => ({
          id: a.id, label: a.label, name: a.name, company: a.company, address: a.address, city: a.city,
          region: a.region, postal: a.postal, country: a.country, phone: a.phone, isDefault: a.isDefault, isBilling: a.isBilling,
        }))}
        sellers={members.filter((m) => m.scopes.includes("SELL")).map((m) => ({ userId: m.userId, name: m.name }))}
        isSupplier={org.isSupplier}
        canManage={manager}
        canEditAddresses={mayEditAddresses(org)}
      />
    </div>
  );
}
