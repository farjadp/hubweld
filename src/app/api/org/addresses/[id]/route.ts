import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg } from "@/lib/org";
import { addressPatch, deleteAddress, saveAddress } from "@/lib/org-addresses";
import { invalid, signInRequired, teamErrorResponse } from "../../_respond";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ id: string }> };

/** PATCH — edit an address, or make it the default / billing address. */
export async function PATCH(req: Request, props: P) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  const parsed = addressPatch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message);
  try {
    await saveAddress(await actingOrg(me), parsed.data, params.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return teamErrorResponse(e);
  }
}

export async function DELETE(_req: Request, props: P) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  try {
    await deleteAddress(await actingOrg(me), params.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return teamErrorResponse(e);
  }
}
