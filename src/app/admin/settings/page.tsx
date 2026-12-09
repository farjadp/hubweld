import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin-guard";
import { settingsView } from "@/lib/settings-view";
import SettingsPanel from "./SettingsPanel";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  if (!(await requireAdmin())) redirect("/login?callbackUrl=/admin/settings");
  return (
    <div className="max-w-4xl">
      <h1 className="text-3xl font-black tracking-tight">Settings</h1>
      <p className="mt-1 text-slate-600">Business settings that apply to new orders. Every change is logged below.</p>
      <SettingsPanel initial={await settingsView()} />
    </div>
  );
}
