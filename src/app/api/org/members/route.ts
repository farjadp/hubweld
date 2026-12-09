import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg } from "@/lib/org";
import { listMembers } from "@/lib/org-team";
import { signInRequired } from "../_respond";

export const dynamic = "force-dynamic";

/** GET — the team of the acting organization. Any member may see it. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  return NextResponse.json({ members: await listMembers(await actingOrg(me)) });
}
