import { SITE_URL } from "@/lib/site";
import { sendMailSafe } from "@/lib/email";
import { layout, button, htmlT, strong, textT } from "@/lib/email-templates";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatDate } from "@/lib/i18n/translate";
import { teamEmails } from "@/lib/i18n/messages/emails";

/**
 * The team invitation. The link carries the raw token; only its hash is stored.
 * The invitee may have no account yet, so it is written in the inviter's language.
 */
export async function sendInvitationEmail(input: {
  to: string;
  token: string;
  organizationName: string;
  inviterName: string;
  expiresAt: Date;
  locale?: Locale;
}): Promise<void> {
  const locale = input.locale ?? DEFAULT_LOCALE;
  const t = textT(teamEmails, locale);
  const h = htmlT(teamEmails, locale);
  const link = `${SITE_URL}/invite/${encodeURIComponent(input.token)}`;
  const expires = formatDate(input.expiresAt, locale, { month: "long", day: "numeric", year: "numeric" });
  const names = { inviter: input.inviterName, org: input.organizationName };
  await sendMailSafe({
    to: input.to,
    subject: t("inviteSubject", names),
    html: layout({
      locale,
      preheader: t("invitePreheader", { org: input.organizationName }),
      heading: t("inviteHeading"),
      body: `<p style="margin:0 0 12px 0;">${h("inviteLead", { inviter: input.inviterName }, { org: strong(input.organizationName, locale) })}</p>
        <p style="margin:0;">${h("inviteSignIn", {}, { email: strong(input.to, locale) })}</p>
        ${button(link, t("inviteAccept"), locale)}
        <p style="margin:12px 0 0 0;font-size:13px;color:#5B6472;">${h("inviteExpiry", { date: expires })}</p>`,
    }),
    text: `${t("inviteLeadText", names)}\n\n${t("inviteSignInText", { email: input.to })}\n${link}\n\n${t("inviteExpiry", { date: expires })}`,
  });
}
