import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg } from "@/lib/org";
import { revokeInvitation } from "@/lib/org-team";
import { signInRequired, teamErrorResponse } from "../../_respond";

export const dynamic = "force-dynamic";

/** DELETE — revoke a pending invitation. */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  try {
    await revokeInvitation(await actingOrg(me), params.id);
  } catch (e) {
    return teamErrorResponse(e);
  }
  return NextResponse.json({ ok: true });
}
