"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";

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
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const base = `/api/requests/${requestId}/quotes/${quoteId}`;

  async function load() {
    const res = await fetch(`${base}/messages`, { cache: "no-store" });
    if (res.ok) setMessages((await res.json()).messages);
    else setErr("Could not load messages");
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
      setErr(errorMessage(e, "Could not send"));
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
        Messages{count ? ` (${count})` : ""}{revisionRequested ? " · revision requested" : ""}
      </button>
    );
  }

  return (
    <div className="space-y-2 rounded-sm border border-slate-200 p-3 text-sm">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Messages with {label}</span>
        <button type="button" className="text-xs text-slate-500 hover:text-slate-900" onClick={() => setOpen(false)}>Close</button>
      </div>
      {messages === null ? (
        <p className="text-xs text-slate-500">Loading…</p>
      ) : messages.length === 0 ? (
        <p className="text-xs text-slate-500">No messages yet.</p>
      ) : (
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {messages.map((m) => (
            <li key={m.id} className={`rounded-sm px-3 py-2 ${m.mine ? "ms-8 bg-slate-100" : "me-8 bg-blue-600/5"}`}>
              <div className="whitespace-pre-line">{m.body}</div>
              <div className="mt-0.5 text-xs text-slate-500">
                {m.mine ? "You" : m.side === "BUYER" ? "Buyer" : label} · {new Date(m.createdAt).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}
              </div>
            </li>
          ))}
        </ul>
      )}
      <label className="sr-only" htmlFor={`msg-${quoteId}`}>Message</label>
      <textarea id={`msg-${quoteId}`} className="input min-h-[64px]" maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Ask about a line, a substitute or delivery" />
      <p className="text-xs text-slate-500">Email addresses and phone numbers stay hidden until the award.</p>
      {err && <p className="text-xs text-brand" role="alert">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary text-sm" disabled={busy || !body.trim()} onClick={() => send("message")}>Send</button>
        {canAskRevision && !revisionRequested && (
          <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => send("revision")}>Ask for a revision</button>
        )}
      </div>
    </div>
  );
}
