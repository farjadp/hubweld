"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n/client";
import { common } from "@/lib/i18n/messages/common";
import { requestDetail } from "@/lib/i18n/messages/requests-detail";
import { formatDate } from "@/lib/i18n/translate";

type Message = { id: string; side: string; mine: boolean; body: string; createdAt: string };

/**
 * The thread between the buyer and one supplier about one quote, plus (for
 * the buyer) "ask for a revision". Loaded on open; contact details the other
 * side wrote stay hidden until the award.
 */
export default function QuoteThread({
  requestId, quoteId, label, count, canAskRevision = false, revisionRequested = false,
}: {
  requestId: string;
  quoteId: string;
  label: string;
  count: number;
  canAskRevision?: boolean;
  revisionRequested?: boolean;
}) {
  const router = useRouter();
  const locale = useLocale();
  const t = useT(requestDetail);
  const tc = useT(common);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const base = `/api/requests/${requestId}/quotes/${quoteId}`;

  async function load() {
    const res = await fetch(`${base}/messages`, { cache: "no-store" });
    if (res.ok) setMessages((await res.json()).messages);
    else setErr(t("loadError"));
  }

  async function send(kind: "message" | "revision") {
    if (kind === "message" && !body.trim()) return;
    setBusy(true);
    setErr("");
    try {
      if (kind === "message") await mutate(`${base}/messages`, { body: { body } });
      else await mutate(`${base}/revision-request`, { body: { message: body } });
      setBody("");
      await load();
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("sendError")));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="text-xs font-semibold text-brand hover:underline"
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        {count ? t("messagesCount", { n: count }) : t("messages")}{revisionRequested ? ` · ${t("revisionRequested")}` : ""}
      </button>
    );
  }

  return (
    <div className="space-y-2 rounded-sm border border-slate-200 p-3 text-sm">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{t("messagesWith", { label })}</span>
        <button type="button" className="text-xs text-slate-500 hover:text-slate-900" onClick={() => setOpen(false)}>{tc("close")}</button>
      </div>
      {messages === null ? (
        <p className="text-xs text-slate-500">{tc("loading")}</p>
      ) : messages.length === 0 ? (
        <p className="text-xs text-slate-500">{t("noMessages")}</p>
      ) : (
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {messages.map((m) => (
            <li key={m.id} className={`rounded-sm px-3 py-2 ${m.mine ? "ms-8 bg-slate-100" : "me-8 bg-blue-600/5"}`}>
              <div className="whitespace-pre-line">{m.body}</div>
              <div className="mt-0.5 text-xs text-slate-500">
                {m.mine ? t("you") : m.side === "BUYER" ? t("buyer") : label} · {formatDate(m.createdAt, locale, { dateStyle: "medium", timeStyle: "short" })}
              </div>
            </li>
          ))}
        </ul>
      )}
      <label className="sr-only" htmlFor={`msg-${quoteId}`}>{t("message")}</label>
      <textarea id={`msg-${quoteId}`} className="input min-h-[64px]" maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t("messagePlaceholder")} />
      <p className="text-xs text-slate-500">{t("contactsHidden")}</p>
      {err && <p className="text-xs text-brand" role="alert">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary text-sm" disabled={busy || !body.trim()} onClick={() => send("message")}>{tc("send")}</button>
        {canAskRevision && !revisionRequested && (
          <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => send("revision")}>{t("askRevision")}</button>
        )}
      </div>
    </div>
  );
}
