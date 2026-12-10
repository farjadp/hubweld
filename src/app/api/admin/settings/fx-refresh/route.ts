import { NextResponse } from "next/server";
import { requireAdmin, forbidden } from "@/lib/admin-guard";
import { refreshRates } from "@/lib/fx";
import { settingsView } from "@/lib/settings-view";

export const dynamic = "force-dynamic";

/** "Refresh now" in /admin/settings: fetch and store today's rates. */
export async function POST() {
  if (!(await requireAdmin())) return forbidden();
  const result = await refreshRates({ force: true });
  return NextResponse.json({ ...result, view: await settingsView() }, { status: result.error ? 502 : 200 });
}
