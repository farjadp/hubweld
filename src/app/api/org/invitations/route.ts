import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, SCOPES } from "@/lib/org";
import { createInvitation, listInvitations } from "@/lib/org-team";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { sendInvitationEmail } from "@/lib/org-emails";
import { asLocale } from "@/lib/email-templates";
import { prisma } from "@/lib/prisma";
import { invalid, signInRequired, teamErrorResponse } from "../_respond";

export const dynamic = "force-dynamic";

/** GET — pending invitations (owners and admins). */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  try {
    return NextResponse.json({ invitations: await listInvitations(await actingOrg(me)) });
  } catch (e) {
    return teamErrorResponse(e);
  }
}

const input = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  role: z.enum(["OWNER", "ADMIN", "MEMBER"]).default("MEMBER"),
  scopes: z.array(z.enum(SCOPES)).max(SCOPES.length).default(["BUY", "SELL"]),
});

/** POST — invite someone by email. The link in the email is valid for 7 days. */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message);
  const org = await actingOrg(me);

  const limited = await consume(`invite:${org.orgId}`, LIMITS.invite);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });

  try {
    const inv = await createInvitation(org, parsed.data);
    // The invitee may have no account yet, so the email follows the inviter's language.
    const inviter = await prisma.user.findUnique({ where: { id: me.id }, select: { locale: true } });
    await sendInvitationEmail({
      to: parsed.data.email,
      token: inv.token,
      organizationName: org.name,
      inviterName: me.name,
      expiresAt: inv.expiresAt,
      locale: asLocale(inviter?.locale),
    });
    return NextResponse.json({ id: inv.id, expiresAt: inv.expiresAt.toISOString() });
  } catch (e) {
    return teamErrorResponse(e);
  }
}
