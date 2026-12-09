import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, ORG_ROLES, SCOPES } from "@/lib/org";
import { removeMember, updateMember } from "@/lib/org-team";
import { invalid, signInRequired, teamErrorResponse } from "../../_respond";

export const dynamic = "force-dynamic";

const patchInput = z
  .object({ role: z.enum(ORG_ROLES).optional(), scopes: z.array(z.enum(SCOPES)).max(SCOPES.length).optional() })
  .refine((d) => d.role || d.scopes, "Nothing to change");

/** PATCH — change a member's role or scopes (owners and admins; the last owner stays). */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  const parsed = patchInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message);
  try {
    await updateMember(await actingOrg(me), params.id, parsed.data);
  } catch (e) {
    return teamErrorResponse(e);
  }
  return NextResponse.json({ ok: true });
}

/** DELETE — remove a member, or leave when it is yourself. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  try {
    await removeMember(await actingOrg(me), params.id);
  } catch (e) {
    return teamErrorResponse(e);
  }
  return NextResponse.json({ ok: true });
}
