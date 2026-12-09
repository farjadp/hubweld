import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin, forbidden } from "@/lib/admin-guard";
import { isSettingKey, setSetting, SettingError } from "@/lib/settings";
import { settingsView } from "@/lib/settings-view";

export const dynamic = "force-dynamic";

/** Current settings, latest rates and the change history. Admins only, reads included. */
export async function GET() {
  if (!(await requireAdmin())) return forbidden();
  return NextResponse.json(await settingsView());
}

const body = z.object({
  key: z.string(),
  value: z.unknown(),
  /**
   * Enabling an order currency other than CAD needs its code typed back:
   * HubWeld must be able to receive it (multi-currency.md §5).
   */
  confirm: z.string().optional(),
});

/** Change one setting. Validated per key; audited in the same transaction. */
export async function PATCH(req: Request) {
  const me = await requireAdmin();
  if (!me) return forbidden();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isSettingKey(parsed.data.key)) return NextResponse.json({ error: "Unknown setting" }, { status: 400 });
  const { key, value, confirm } = parsed.data;

  if (key === "fx.orderCurrencies" && Array.isArray(value)) {
    const view = await settingsView();
    const added = (value as string[]).filter((c) => !view.orderCurrencies.includes(c as never));
    for (const c of added) {
      if ((confirm ?? "").trim().toUpperCase() !== c) {
        return NextResponse.json({ error: `Type ${c} to confirm HubWeld can receive ${c}.`, needsConfirm: c }, { status: 400 });
      }
    }
    if (added.length > 1) return NextResponse.json({ error: "Enable one currency at a time." }, { status: 400 });
  }

  try {
    await setSetting(key, value, me.id);
  } catch (e) {
    if (e instanceof SettingError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  return NextResponse.json(await settingsView());
}
