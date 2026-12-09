import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { switchOrg } from "@/lib/org-team";
import { invalid, signInRequired, teamErrorResponse } from "../_respond";

export const dynamic = "force-dynamic";

const input = z.object({ organizationId: z.string().min(1) });

/** POST — act for another organization you belong to (web; the app sends X-Org instead). */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid();
  try {
    await switchOrg(me.id, parsed.data.organizationId);
  } catch (e) {
    return teamErrorResponse(e);
  }
  return NextResponse.json({ ok: true });
}
