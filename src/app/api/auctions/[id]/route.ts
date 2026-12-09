import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg } from "@/lib/org";
import { loadAuction, viewFor } from "@/lib/auction-server";

export const dynamic = "force-dynamic";

/** GET — the lot as this viewer may see it (sealed bids: see auctionForViewer). */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const a = await loadAuction(params.id, me.id);
  if (!a) return NextResponse.json({ error: "Lot not found" }, { status: 404 });
  const org = await actingOrg(me);
  return NextResponse.json(await viewFor(a, { userId: me.id, orgId: org.orgId, role: me.role }));
}
