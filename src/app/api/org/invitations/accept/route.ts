import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { acceptInvitation } from "@/lib/org-team";
import { invalid, signInRequired, teamErrorResponse } from "../../_respond";

export const dynamic = "force-dynamic";

const input = z.object({ token: z.string().min(20).max(200) });

/** POST — accept an invitation as the signed-in user (whose email must be the invited one). */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid();
  try {
    return NextResponse.json(await acceptInvitation(me, parsed.data.token));
  } catch (e) {
    return teamErrorResponse(e);
  }
}
