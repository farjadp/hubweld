import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, isManager } from "@/lib/org";
import { myOrganizations, updateOrganization } from "@/lib/org-team";
import { prisma } from "@/lib/prisma";
import { CURRENCIES } from "@/lib/currency";
import type { OrgDTO } from "@/lib/api-types";
import { invalid, signInRequired, teamErrorResponse } from "./_respond";

export const dynamic = "force-dynamic";

/** GET — the organization the caller acts for, what they may do in it, and every organization they belong to. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  const org = await actingOrg(me);
  const o = await prisma.organization.findUniqueOrThrow({ where: { id: org.orgId } });
  const body: OrgDTO = {
    id: o.id,
    name: o.name,
    kind: o.kind as OrgDTO["kind"],
    role: org.role,
    scopes: [...org.scopes],
    canSell: org.isSupplier && org.scopes.has("SELL"),
    supplierApproved: org.supplierApproved,
    legalName: o.legalName,
    taxNumber: o.taxNumber,
    country: o.country,
    salesContactUserId: o.salesContactUserId,
    defaultCurrency: o.defaultCurrency,
    payoutCurrency: o.payoutCurrency,
    canManage: isManager(org),
    memberships: await myOrganizations(me.id),
  };
  return NextResponse.json(body);
}

const patchInput = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  legalName: z.string().trim().max(200).optional(),
  taxNumber: z.string().trim().max(60).optional(),
  country: z.string().trim().max(2).optional(),
  salesContactUserId: z.string().min(1).nullable().optional(),
  defaultCurrency: z.enum(CURRENCIES).optional(),
  payoutCurrency: z.enum(CURRENCIES).optional(),
});

/** PATCH — edit the company (owners and admins). */
export async function PATCH(req: Request) {
  const me = await getCurrentUser();
  if (!me) return signInRequired();
  const parsed = patchInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message);
  try {
    await updateOrganization(await actingOrg(me), parsed.data);
  } catch (e) {
    return teamErrorResponse(e);
  }
  return NextResponse.json({ ok: true });
}
