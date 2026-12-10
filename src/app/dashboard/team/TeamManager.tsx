"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n/client";
import { team } from "@/lib/i18n/messages/team";
import { common } from "@/lib/i18n/messages/common";
import { formatDate } from "@/lib/i18n/translate";

type Scope = "BUY" | "SELL" | "FINANCE";
type Role = "OWNER" | "ADMIN" | "MEMBER";
type Member = { id: string; userId: string; name: string; email: string; role: Role; scopes: Scope[]; isYou: boolean };
type Invitation = { id: string; email: string; role: string; scopes: Scope[]; expiresAt: string };
type Org = { id: string; name: string; role: Role; isSupplier: boolean };
type Membership = { id: string; name: string; kind: string; role: string };

const INVITE_DAYS = 7;

export default function TeamManager({
  org,
  canManage,
  members,
  invitations,
  organizations,
}: {
  org: Org;
  canManage: boolean;
  members: Member[];
  invitations: Invitation[];
  organizations: Membership[];
}) {
  const router = useRouter();
  const t = useT(team);
  const tc = useT(common);
  const locale = useLocale();
  const scopeLabel = (s: Scope) => t(`scope_${s}`);
  const scopeHelp = (s: Scope) => t(`scopeHelp_${s}`);
  const roleLabel = (r: string) => (r === "OWNER" || r === "ADMIN" || r === "MEMBER" ? t(`role_${r}`) : r);
  const date = (iso: string) => formatDate(iso, locale, { month: "short", day: "numeric" });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [invite, setInvite] = useState<{ email: string; role: Role; scopes: Scope[] }>({
    email: "",
    role: "MEMBER",
    scopes: org.isSupplier ? ["SELL"] : ["BUY"],
  });
  const [name, setName] = useState(org.name);

  async function run(key: string, fn: () => Promise<unknown>, done = "") {
    setBusy(key);
    setErr("");
    setNote("");
    try {
      await fn();
      if (done) setNote(done);
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const ownerMayTouch = (m: Member) => org.role === "OWNER" || m.role !== "OWNER";
  const toggle = (list: Scope[], s: Scope) => (list.includes(s) ? list.filter((x) => x !== s) : [...list, s]);

  return (
    <div className="grid gap-8">
      {err && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      {note && <p role="status" className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{note}</p>}

      {organizations.length > 1 && (
        <section>
          <h2 className="mb-2 font-bold">{t("youActFor")}</h2>
          <div className="flex flex-wrap gap-2">
            {organizations.map((o) => (
              <button
                key={o.id}
                type="button"
                disabled={o.id === org.id || busy !== null}
                onClick={() => run(`switch-${o.id}`, () => mutate("/api/org/switch", { method: "POST", body: { organizationId: o.id } }))}
                className={o.id === org.id ? "btn-primary text-sm" : "btn-secondary text-sm"}
                aria-pressed={o.id === org.id}
              >
                {o.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {canManage && (
        <section className="card">
          <h2 className="font-bold">{t("companyName")}</h2>
          <form
            className="mt-3 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run("rename", () => mutate("/api/org", { method: "PATCH", body: { name } }), t("saved"));
            }}
          >
            <label htmlFor="org-name" className="sr-only">{t("companyName")}</label>
            <input id="org-name" className="input max-w-sm flex-1" value={name} onChange={(e) => setName(e.target.value)} minLength={2} required />
            <button className="btn-secondary text-sm" disabled={busy !== null || name.trim() === org.name}>{tc("save")}</button>
          </form>
        </section>
      )}

      <section>
        <h2 className="mb-3 font-bold">{t("members")}</h2>
        <ul className="grid gap-2">
          {members.map((m) => {
            const editable = canManage && !m.isYou && ownerMayTouch(m);
            return (
              <li key={m.id} className="card grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
                <div>
                  <div className="font-semibold">
                    {m.name} {m.isYou && <span className="text-sm font-normal text-slate-500">{t("you")}</span>}
                  </div>
                  <div className="text-sm text-slate-600">{m.email}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {editable ? (
                    <>
                      <label className="sr-only" htmlFor={`role-${m.id}`}>{t("roleFor", { name: m.name })}</label>
                      <select
                        id={`role-${m.id}`}
                        className="input w-auto py-1 text-sm"
                        value={m.role}
                        disabled={busy !== null}
                        onChange={(e) => run(`role-${m.id}`, () => mutate(`/api/org/members/${m.id}`, { method: "PATCH", body: { role: e.target.value } }))}
                      >
                        {(org.role === "OWNER" ? ["OWNER", "ADMIN", "MEMBER"] : ["ADMIN", "MEMBER"]).map((r) => (
                          <option key={r} value={r}>{roleLabel(r)}</option>
                        ))}
                      </select>
                      {m.role === "MEMBER" &&
                        (["BUY", "SELL", "FINANCE"] as Scope[]).map((s) => (
                          <label key={s} className="flex items-center gap-1 text-sm" title={scopeHelp(s)}>
                            <input
                              type="checkbox"
                              checked={m.scopes.includes(s)}
                              disabled={busy !== null}
                              onChange={() =>
                                run(`scope-${m.id}`, () => mutate(`/api/org/members/${m.id}`, { method: "PATCH", body: { scopes: toggle(m.scopes, s) } }))
                              }
                            />
                            {scopeLabel(s)}
                          </label>
                        ))}
                    </>
                  ) : (
                    <span className="badge bg-slate-100" title={t(`roleHelp_${m.role}`)}>
                      {roleLabel(m.role)}
                      {m.role === "MEMBER" && ` · ${m.scopes.map(scopeLabel).join(locale === "fa" ? "، " : ", ") || t("noScopes")}`}
                    </span>
                  )}
                  {(editable || (m.isYou && organizations.length > 1)) && (
                    <button
                      type="button"
                      className="text-sm font-semibold text-red-700 hover:underline disabled:opacity-50"
                      disabled={busy !== null}
                      onClick={() => {
                        if (!confirm(m.isYou ? t("confirmLeave", { org: org.name }) : t("confirmRemove", { name: m.name, org: org.name }))) return;
                        run(`remove-${m.id}`, () => mutate(`/api/org/members/${m.id}`, { method: "DELETE" }));
                      }}
                    >
                      {m.isYou ? t("leave") : tc("remove")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs text-slate-500">{t("ownersNote")}</p>
      </section>

      {canManage && (
        <section className="card">
          <h2 className="font-bold">{t("inviteTitle")}</h2>
          <p className="mt-1 text-sm text-slate-600">{t("inviteBody", { days: INVITE_DAYS })}</p>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                "invite",
                async () => {
                  await mutate("/api/org/invitations", { method: "POST", body: invite });
                  setInvite((v) => ({ ...v, email: "" }));
                },
                t("inviteSent", { email: invite.email })
              );
            }}
          >
            <div>
              <label className="label" htmlFor="invite-email">{t("email")}</label>
              <input id="invite-email" type="email" dir="ltr" className="input" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} required />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm">
                {t("role")}
                <select className="input w-auto py-1" value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value as Role })}>
                  {(org.role === "OWNER" ? ["MEMBER", "ADMIN", "OWNER"] : ["MEMBER", "ADMIN"]).map((r) => (
                    <option key={r} value={r}>{roleLabel(r)}</option>
                  ))}
                </select>
              </label>
              {invite.role === "MEMBER" &&
                (["BUY", "SELL", "FINANCE"] as Scope[]).map((s) => (
                  <label key={s} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={invite.scopes.includes(s)} onChange={() => setInvite({ ...invite, scopes: toggle(invite.scopes, s) })} />
                    {scopeLabel(s)} <span className="text-slate-500">({scopeHelp(s)})</span>
                  </label>
                ))}
            </div>
            <div>
              <button className="btn-primary text-sm" disabled={busy !== null}>{busy === "invite" ? tc("sending") : t("sendInvitation")}</button>
            </div>
          </form>
        </section>
      )}

      {canManage && invitations.length > 0 && (
        <section>
          <h2 className="mb-3 font-bold">{t("pendingInvitations")}</h2>
          <ul className="grid gap-2">
            {invitations.map((i) => (
              <li key={i.id} className="card flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <span>
                  <span className="font-semibold" dir="ltr">{i.email}</span> · {roleLabel(i.role)} · {t("until", { date: date(i.expiresAt) })}
                </span>
                <button
                  type="button"
                  className="font-semibold text-red-700 hover:underline disabled:opacity-50"
                  disabled={busy !== null}
                  onClick={() => run(`revoke-${i.id}`, () => mutate(`/api/org/invitations/${i.id}`, { method: "DELETE" }))}
                >
                  {t("revoke")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
