import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { deletionProblem, dropPersonalOrgOf } from "@/lib/org-team";
import { syncSupplierOrg } from "@/lib/org";
import { requireAdmin, forbidden } from "@/lib/admin-guard";

const patchSchema = z.object({
  approved: z.boolean().optional(),
  businessName: z.string().min(2).optional(),
  description: z.string().optional(),
  website: z.string().optional(),
});

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireAdmin();
  if (!me) return forbidden();
  const profile = await prisma.supplierProfile.findUnique({ where: { id: params.id } });
  if (!profile) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = patchSchema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await prisma.supplierProfile.update({ where: { id: params.id }, data: parsed.data });
  // Approval is read from the organization now.
  await syncSupplierOrg(profile.userId);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireAdmin();
  if (!me) return forbidden();
  const profile = await prisma.supplierProfile.findUnique({ where: { id: params.id }, include: { user: true } });
  if (!profile) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const ownerProblem = await deletionProblem(profile.userId, "admin");
  if (ownerProblem) return NextResponse.json({ error: ownerProblem }, { status: 409 });
  try {
    await prisma.user.delete({ where: { id: profile.userId } });
  } catch (e) {
    return deleteRefused(e);
  }
  await dropPersonalOrgOf(profile.userId);
  return NextResponse.json({ ok: true });
}

/** Orders and payouts are financial records; their foreign keys refuse the delete. */
function deleteRefused(e: unknown) {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
    return NextResponse.json(
      { error: "This account has orders or payouts on record and cannot be deleted. Ban it instead." },
      { status: 409 }
    );
  }
  throw e;
}
