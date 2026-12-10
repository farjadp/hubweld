"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { useT } from "@/lib/i18n/client";
import { auth } from "@/lib/i18n/messages/auth";

export default function AcceptInvitation({ token, organizationName }: { token: string; organizationName: string }) {
  const router = useRouter();
  const t = useT(auth);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function accept() {
    setBusy(true);
    setErr("");
    try {
      await mutate("/api/org/invitations/accept", { method: "POST", body: { token } });
      router.push("/dashboard/team");
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div>
      {err && <p role="alert" className="mb-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      <button type="button" className="btn-primary" onClick={accept} disabled={busy}>
        {busy ? t("joining") : t("joinOrg", { org: organizationName })}
      </button>
    </div>
  );
}
