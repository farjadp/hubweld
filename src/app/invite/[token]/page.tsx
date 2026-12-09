import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { previewInvitation } from "@/lib/org-team";
import AcceptInvitation from "./AcceptInvitation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Team invitation", robots: { index: false } };

/** Landing page for an emailed team invitation. */
export default async function InvitePage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const invite = await previewInvitation(params.token);
  const session = await getServerSession(authOptions);
  const me = session?.user as { email: string } | undefined;
  const back = encodeURIComponent(`/invite/${params.token}`);

  return (
    <div className="mx-auto max-w-lg py-16">
      <span className="section-label">Team invitation</span>
      {!invite ? (
        <>
          <h1 className="mt-3 font-display text-4xl font-bold uppercase tracking-tight">Link expired</h1>
          <p className="mt-3 text-slate-600">This invitation was used, revoked or has expired. Ask the person who invited you to send a new one.</p>
        </>
      ) : (
        <>
          <h1 className="mt-3 font-display text-4xl font-bold uppercase tracking-tight">Join {invite.organizationName}</h1>
          <p className="mt-3 text-slate-600">
            {invite.invitedBy || "A colleague"} invited <strong>{invite.email}</strong> to buy and sell for {invite.organizationName} on HubWeld.
          </p>
          <div className="mt-6">
            {!me ? (
              <div className="flex flex-wrap gap-3">
                <Link href={`/login?callbackUrl=${back}`} className="btn-primary">Sign in to accept</Link>
                <Link href={`/register?callbackUrl=${back}`} className="btn-secondary">Create an account</Link>
              </div>
            ) : me.email.toLowerCase() !== invite.email.toLowerCase() ? (
              <p role="alert" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                You are signed in as {me.email}. Sign out and sign in with {invite.email} to accept.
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
