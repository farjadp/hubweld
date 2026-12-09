import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin, forbidden } from "@/lib/admin-guard";
import { APPROVAL_ACTIONS, ApprovalError, decide } from "@/lib/org-approval";

export const dynamic = "force-dynamic";

const input = z.object({ action: z.enum(APPROVAL_ACTIONS), note: z.string().trim().max(1000).default("") });

/** POST — approve an organization to buy or sell, revoke it, or refuse the application. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireAdmin();
  if (!me) return forbidden();
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  if (parsed.data.action === "refuse" && !parsed.data.note) {
    return NextResponse.json({ error: "Say why, so the applicant knows what to fix." }, { status: 400 });
  }
  try {
    await decide(params.id, parsed.data.action, parsed.data.note);
  } catch (e) {
    if (e instanceof ApprovalError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  return NextResponse.json({ ok: true });
}
