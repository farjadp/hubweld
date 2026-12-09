import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import ProfileForm from "./ProfileForm";
import { getT } from "@/lib/i18n/server";
import { welderProfile } from "@/lib/i18n/messages/dashboard";

export const dynamic = "force-dynamic";

function parseGallery(json?: string | null): string[] {
  if (!json) return [];
  try { const a = JSON.parse(json); return Array.isArray(a) ? a.filter((x) => typeof x === "string") : []; }
  catch { return []; }
}
function splitList(s?: string | null): string[] {
  return (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
}

export default async function ProfilePage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/profile");
  const me = session.user as any;
  if (me.role !== "WELDER") redirect("/dashboard");
  const profile = await prisma.welderProfile.findUnique({ where: { userId: me.id } });
  const approved = profile?.approved ?? false;
  const t = getT(welderProfile);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-2 text-3xl font-black tracking-tight">{t("title")}</h1>
      <p className="mb-4 text-slate-600">{t("intro")}</p>

      {/* A welder previously had no way to tell whether they were verified. */}
      <div
        className={`mb-6 rounded-sm border px-4 py-3 text-sm ${
          approved
            ? "border-green-600/30 bg-green-50 text-green-800"
            : "border-amber-500/40 bg-amber-50 text-amber-900"
        }`}
      >
        {approved ? (
          <>
            <strong>{t("verified")}</strong> {t("verifiedBody")}
          </>
        ) : (
          <>
            <strong>{t("notVerified")}</strong> {t("notVerifiedBody")}
          </>
        )}
      </div>
      <ProfileForm initial={{
        bio: profile?.bio ?? "",
        skills: profile?.skills ?? "",
        certifications: profile?.certifications ?? "",
        serviceArea: profile?.serviceArea ?? "",
        hourlyRate: profile?.hourlyRate ?? null,
        yearsExp: profile?.yearsExp ?? null,
        avatarUrl: profile?.avatarUrl ?? "",
        resumeUrl: profile?.resumeUrl ?? "",
        gallery: parseGallery(profile?.galleryJson),
        languages: splitList(profile?.languages),
        country: profile?.country ?? "",
        serviceCountries: splitList(profile?.serviceCountries),
      }} />
    </div>
  );
}
