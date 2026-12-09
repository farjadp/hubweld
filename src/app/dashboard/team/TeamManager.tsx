"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";

type Scope = "BUY" | "SELL" | "FINANCE";
type Role = "OWNER" | "ADMIN" | "MEMBER";
type Member = { id: string; userId: string; name: string; email: string; role: Role; scopes: Scope[]; isYou: boolean };
type Invitation = { id: string; email: string; role: string; scopes: Scope[]; expiresAt: string };
type Org = { id: string; name: string; role: Role; isSupplier: boolean };
type Membership = { id: string; name: string; kind: string; role: string };

const SCOPE_LABEL: Record<Scope, string> = { BUY: "Buy", SELL: "Sell", FINANCE: "Finance" };
const SCOPE_HELP: Record<Scope, string> = {
  BUY: "check out and post requests",
  SELL: "manage products, quote and ship orders",
  FINANCE: "see payouts and invoices",
};
const ROLE_HELP: Record<Role, string> = {
  OWNER: "Everything, including other owners",
  ADMIN: "Manages the team and the company, every scope",
  MEMBER: "Only the scopes ticked",
};

const date = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric" });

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
          <h2 className="mb-2 font-bold">You act for</h2>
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
          <h2 className="font-bold">Company name</h2>
          <form
            className="mt-3 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run("rename", () => mutate("/api/org", { method: "PATCH", body: { name } }), "Saved.");
            }}
          >
            <label htmlFor="org-name" className="sr-only">Company name</label>
            <input id="org-name" className="input max-w-sm flex-1" value={name} onChange={(e) => setName(e.target.value)} minLength={2} required />
            <button className="btn-secondary text-sm" disabled={busy !== null || name.trim() === org.name}>Save</button>
          </form>
        </section>
      )}

      <section>
        <h2 className="mb-3 font-bold">Members</h2>
        <ul className="grid gap-2">
          {members.map((m) => {
            const editable = canManage && !m.isYou && ownerMayTouch(m);
            return (
              <li key={m.id} className="card grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
                <div>
                  <div className="font-semibold">
                    {m.name} {m.isYou && <span className="text-sm font-normal text-slate-500">(you)</span>}
                  </div>
                  <div className="text-sm text-slate-600">{m.email}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {editable ? (
                    <>
                      <label className="sr-only" htmlFor={`role-${m.id}`}>Role for {m.name}</label>
                      <select
                        id={`role-${m.id}`}
                        className="input w-auto py-1 text-sm"
                        value={m.role}
                        disabled={busy !== null}
                        onChange={(e) => run(`role-${m.id}`, () => mutate(`/api/org/members/${m.id}`, { method: "PATCH", body: { role: e.target.value } }))}
                      >
                        {(org.role === "OWNER" ? ["OWNER", "ADMIN", "MEMBER"] : ["ADMIN", "MEMBER"]).map((r) => (
                          <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>
                        ))}
                      </select>
                      {m.role === "MEMBER" &&
                        (["BUY", "SELL", "FINANCE"] as Scope[]).map((s) => (
                          <label key={s} className="flex items-center gap-1 text-sm" title={SCOPE_HELP[s]}>
                            <input
                              type="checkbox"
                              checked={m.scopes.includes(s)}
                              disabled={busy !== null}
                              onChange={() =>
                                run(`scope-${m.id}`, () => mutate(`/api/org/members/${m.id}`, { method: "PATCH", body: { scopes: toggle(m.scopes, s) } }))
                              }
                            />
                            {SCOPE_LABEL[s]}
                          </label>
                        ))}
                    </>
                  ) : (
                    <span className="badge bg-slate-100" title={ROLE_HELP[m.role]}>
                      {m.role.charAt(0) + m.role.slice(1).toLowerCase()}
                      {m.role === "MEMBER" && ` · ${m.scopes.map((s) => SCOPE_LABEL[s]).join(", ") || "no scopes"}`}
                    </span>
                  )}
                  {(editable || (m.isYou && organizations.length > 1)) && (
                    <button
                      type="button"
                      className="text-sm font-semibold text-red-700 hover:underline disabled:opacity-50"
                      disabled={busy !== null}
                      onClick={() => {
                        if (!confirm(m.isYou ? `Leave ${org.name}?` : `Remove ${m.name} from ${org.name}? They lose access at once.`)) return;
                        run(`remove-${m.id}`, () => mutate(`/api/org/members/${m.id}`, { method: "DELETE" }));
                      }}
                    >
                      {m.isYou ? "Leave" : "Remove"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs text-slate-500">Owners and admins hold every scope. A company always keeps at least one owner.</p>
      </section>

      {canManage && (
        <section className="card">
          <h2 className="font-bold">Invite a colleague</h2>
          <p className="mt-1 text-sm text-slate-600">They get an email with a link that works for 7 days, and sign in with that address to join.</p>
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
                `Invitation sent to ${invite.email}.`
              );
            }}
          >
            <div>
              <label className="label" htmlFor="invite-email">Email</label>
              <input id="invite-email" type="email" className="input" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} required />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm">
                Role
                <select className="input w-auto py-1" value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value as Role })}>
                  {(org.role === "OWNER" ? ["MEMBER", "ADMIN", "OWNER"] : ["MEMBER", "ADMIN"]).map((r) => (
                    <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>
                  ))}
                </select>
              </label>
              {invite.role === "MEMBER" &&
                (["BUY", "SELL", "FINANCE"] as Scope[]).map((s) => (
                  <label key={s} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={invite.scopes.includes(s)} onChange={() => setInvite({ ...invite, scopes: toggle(invite.scopes, s) })} />
                    {SCOPE_LABEL[s]} <span className="text-slate-500">({SCOPE_HELP[s]})</span>
                  </label>
                ))}
            </div>
            <div>
              <button className="btn-primary text-sm" disabled={busy !== null}>{busy === "invite" ? "Sending…" : "Send invitation"}</button>
            </div>
          </form>
        </section>
      )}

      {canManage && invitations.length > 0 && (
        <section>
          <h2 className="mb-3 font-bold">Pending invitations</h2>
          <ul className="grid gap-2">
            {invitations.map((i) => (
              <li key={i.id} className="card flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <span>
                  <span className="font-semibold">{i.email}</span> · {i.role.charAt(0) + i.role.slice(1).toLowerCase()} · until {date(i.expiresAt)}
                </span>
                <button
                  type="button"
                  className="font-semibold text-red-700 hover:underline disabled:opacity-50"
                  disabled={busy !== null}
                  onClick={() => run(`revoke-${i.id}`, () => mutate(`/api/org/invitations/${i.id}`, { method: "DELETE" }))}
                >
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
