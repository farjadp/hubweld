import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg } from "@/lib/org";
import { revokeInvitation } from "@/lib/org-team";
import { signInRequired, teamErrorResponse } from "../../_respond";

export const dynamic = "force-dynamic";

/** DELETE — revoke a pending invitation. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  try {
    await revokeInvitation(await actingOrg(me), params.id);
  } catch (e) {
    return teamErrorResponse(e);
  }
  return NextResponse.json({ ok: true });
}
