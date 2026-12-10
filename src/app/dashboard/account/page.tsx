import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import AccountForm from "./AccountForm";
import DeleteAccount from "./DeleteAccount";
import { getT } from "@/lib/i18n/server";
import { account } from "@/lib/i18n/messages/account";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return { title: (await getT(account))("metaTitle") };
}

export default async function AccountPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/account");
  const me = session.user;

  const user = await prisma.user.findUnique({
    where: { id: me.id },
    include: { supplierProfile: true },
  });
  if (!user) redirect("/login");
  const t = await getT(account);

  return (
    <div className="mx-auto max-w-2xl py-10">
      <h1 className="font-display text-4xl font-bold uppercase tracking-tight">{t("title")}</h1>
      <p className="mt-2 text-slate-600">
        {t("intro")}
        {user.role === "WELDER" && (
          <>
            {" "}
            {t("welderIntroBefore")}{" "}
            <Link href="/dashboard/profile" className="text-brand underline underline-offset-2">
              {t("welderLink")}
            </Link>
            {t("welderIntroAfter")}
          </>
        )}
      </p>

      <div className="seam my-6" aria-hidden />

      <AccountForm
        role={user.role}
        email={user.email}
        name={user.name}
        city={user.city ?? ""}
        phone={user.phone ?? ""}
        supplier={
          user.supplierProfile
            ? {
                businessName: user.supplierProfile.businessName,
                description: user.supplierProfile.description,
                website: user.supplierProfile.website,
                id: user.supplierProfile.id,
                companyType: user.supplierProfile.companyType,
                brands: user.supplierProfile.brands,
                markets: user.supplierProfile.markets,
                certifications: user.supplierProfile.certifications,
                yearFounded: user.supplierProfile.yearFounded,
                employees: user.supplierProfile.employees,
                linkedinUrl: user.supplierProfile.linkedinUrl,
                youtubeUrl: user.supplierProfile.youtubeUrl,
              }
            : null
        }
      />

      {user.role !== "ADMIN" && <DeleteAccount />}
    </div>
  );
}
