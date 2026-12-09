import { SITE_URL } from "@/lib/site";
import { sendMailSafe } from "@/lib/email";
import { layout, button, escapeHtml } from "@/lib/email-templates";

/** The team invitation. The link carries the raw token; only its hash is stored. */
export async function sendInvitationEmail(input: {
  to: string;
  token: string;
  organizationName: string;
  inviterName: string;
  expiresAt: Date;
}): Promise<void> {
  const link = `${SITE_URL}/invite/${encodeURIComponent(input.token)}`;
  const expires = input.expiresAt.toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" });
  const org = escapeHtml(input.organizationName);
  const inviter = escapeHtml(input.inviterName);
  await sendMailSafe({
    to: input.to,
    subject: `${input.inviterName} invited you to ${input.organizationName} on HubWeld`,
    html: layout({
      preheader: `Join ${input.organizationName} on HubWeld`,
      heading: "You're invited",
      body: `<p style="margin:0 0 12px 0;">${inviter} invited you to join <strong>${org}</strong> on HubWeld, to buy and sell for the company with your own sign-in.</p>
        <p style="margin:0;">Sign in, or create an account, with <strong>${escapeHtml(input.to)}</strong>, then accept.</p>
        ${button(link, "Accept invitation")}
        <p style="margin:12px 0 0 0;font-size:13px;color:#5B6472;">The link works until ${expires}. If you were not expecting this, ignore it.</p>`,
    }),
    text: `${input.inviterName} invited you to join ${input.organizationName} on HubWeld.\n\nSign in or create an account with ${input.to}, then accept:\n${link}\n\nThe link works until ${expires}. If you were not expecting this, ignore it.`,
  });
}
