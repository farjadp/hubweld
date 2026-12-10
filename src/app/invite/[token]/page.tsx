import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { previewInvitation } from "@/lib/org-team";
import AcceptInvitation from "./AcceptInvitation";
import { getT } from "@/lib/i18n/server";
import { auth } from "@/lib/i18n/messages/auth";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return { title: (await getT(auth))("inviteTitle"), robots: { index: false } };
}

/** Landing page for an emailed team invitation. */
export default async function InvitePage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const invite = await previewInvitation(params.token);
  const session = await getServerSession(authOptions);
  const me = session?.user as { email: string } | undefined;
  const t = await getT(auth);
  const back = encodeURIComponent(`/invite/${params.token}`);

  // Split around the email so it can stay bold inside the translated sentence.
  const [invitedBefore, invitedAfter = ""] = invite
    ? t("invitedBody", { inviter: invite.invitedBy || t("aColleague"), email: "\u0000", org: invite.organizationName }).split("\u0000")
    : ["", ""];

  return (
    <div className="mx-auto max-w-lg py-16">
      <span className="section-label">{t("inviteTitle")}</span>
      {!invite ? (
        <>
          <h1 className="mt-3 font-display text-4xl font-bold uppercase tracking-tight">{t("linkExpired")}</h1>
          <p className="mt-3 text-slate-600">{t("linkExpiredBody")}</p>
        </>
      ) : (
        <>
          <h1 className="mt-3 font-display text-4xl font-bold uppercase tracking-tight">{t("joinOrg", { org: invite.organizationName })}</h1>
          <p className="mt-3 text-slate-600">
            {invitedBefore}<strong dir="ltr">{invite.email}</strong>{invitedAfter}
          </p>
          <div className="mt-6">
            {!me ? (
              <div className="flex flex-wrap gap-3">
                <Link href={`/login?callbackUrl=${back}`} className="btn-primary">{t("signInToAccept")}</Link>
                <Link href={`/register?callbackUrl=${back}`} className="btn-secondary">{t("createAnAccount")}</Link>
              </div>
            ) : me.email.toLowerCase() !== invite.email.toLowerCase() ? (
              <p role="alert" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {t("wrongAccount", { me: me.email, email: invite.email })}
              </p>
            ) : (
              <AcceptInvitation token={params.token} organizationName={invite.organizationName} />
            )}
          </div>
        </>
      )}
    </div>
  );
}
