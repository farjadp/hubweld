"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { DECLINE_REASONS, type DeclineReason } from "@/lib/requests";
import { useLocale, useT } from "@/lib/i18n/client";
import { common } from "@/lib/i18n/messages/common";
import { requestDetail } from "@/lib/i18n/messages/requests-detail";
import { enumLabel } from "../format";

/** The buyer opens an invited request to every approved supplier. */
export function OpenToAllButton({ requestId }: { requestId: string }) {
  const router = useRouter();
  const t = useT(requestDetail);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function open() {
    setBusy(true);
    setErr("");
    try {
      await mutate(`/api/requests/${requestId}/open`, { body: {} });
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" className="btn-secondary text-sm" onClick={open} disabled={busy}>
        {busy ? t("opening") : t("openToAll")}
      </button>
      {err && <p role="alert" className="mt-1 text-sm text-brand">{err}</p>}
    </div>
  );
}

/** An invited supplier says no, with a reason the buyer sees. */
export function DeclineForm({ requestId }: { requestId: string }) {
  const router = useRouter();
  const locale = useLocale();
  const t = useT(requestDetail);
  const tc = useT(common);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<DeclineReason>("NO_STOCK");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await mutate(`/api/requests/${requestId}/decline`, { body: { reason, note } });
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("declineError")));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary text-sm" onClick={() => setOpen(true)}>
        {t("decline")}
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <fieldset>
        <legend className="label">{t("whyDecline")}</legend>
        <div className="grid gap-1 text-sm">
          {DECLINE_REASONS.map((r) => (
            <label key={r} className="flex items-center gap-2">
              <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} /> {enumLabel("decline", r, locale)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="label">{t("noteToBuyerOpt")}</span>
        <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("declinePlaceholder")} />
      </label>
      {err && <p role="alert" className="text-sm text-brand">{err}</p>}
      <div className="flex gap-2">
        <button className="btn-primary text-sm" disabled={busy}>{busy ? tc("sending") : t("decline")}</button>
        <button type="button" className="btn-secondary text-sm" onClick={() => setOpen(false)} disabled={busy}>{tc("back")}</button>
      </div>
    </form>
  );
}
