import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg } from "@/lib/org";
import { addressInput, listAddresses, saveAddress } from "@/lib/org-addresses";
import { invalid, signInRequired, teamErrorResponse } from "../_respond";

export const dynamic = "force-dynamic";

/** GET — the acting company's saved shipping addresses (any member). */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  const org = await actingOrg(me);
  return NextResponse.json({ addresses: await listAddresses(org.orgId) });
}

/** POST — add an address (owners, admins, members with BUY). */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  const parsed = addressInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.errors[0]?.message);
  try {
    const a = await saveAddress(await actingOrg(me), parsed.data);
    return NextResponse.json({ id: a.id }, { status: 201 });
  } catch (e) {
    return teamErrorResponse(e);
  }
}
