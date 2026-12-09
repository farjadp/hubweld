import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { deletionProblem, dropPersonalOrgOf } from "@/lib/org-team";
import { syncSupplierOrg } from "@/lib/org";
import { requireAdmin, forbidden } from "@/lib/admin-guard";

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireAdmin();
  if (!me) return forbidden();
  const body = await req.json();
  const { action } = body;
  switch (action) {
    case "ban": await prisma.user.update({ where: { id: params.id }, data: { banned: true } }); break;
    case "unban": await prisma.user.update({ where: { id: params.id }, data: { banned: false } }); break;
    case "approveWelder": await prisma.welderProfile.update({ where: { userId: params.id }, data: { approved: true } }); break;
    case "unapproveWelder": await prisma.welderProfile.update({ where: { userId: params.id }, data: { approved: false } }); break;
    case "changeRole": {
      const role = body.role as string;
      if (!["CUSTOMER", "WELDER", "SUPPLIER", "ADMIN"].includes(role))
        return NextResponse.json({ error: "Invalid role" }, { status: 400 });
      await prisma.user.update({ where: { id: params.id }, data: { role } });
      if (role === "WELDER") {
        await prisma.welderProfile.upsert({ where: { userId: params.id }, create: { userId: params.id }, update: {} });
      }
      if (role === "SUPPLIER") {
        await prisma.supplierProfile.upsert({ where: { userId: params.id }, create: { userId: params.id }, update: {} });
      }
      await syncSupplierOrg(params.id);
      break;
    }
    default: return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireAdmin();
  if (!me) return forbidden();
  const body = await req.json();
  const user = await prisma.user.findUnique({ where: { id: params.id } });
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (body.name || body.email || body.city !== undefined) {
    await prisma.user.update({ where: { id: params.id }, data: {
      ...(body.name ? { name: body.name } : {}),
      ...(body.email ? { email: body.email } : {}),
      ...(body.city !== undefined ? { city: body.city } : {}),
    }});
  }
  if (user.role === "WELDER" && body.profile) {
    await prisma.welderProfile.upsert({
      where: { userId: params.id },
      create: { userId: params.id, ...body.profile },
      update: body.profile,
    });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireAdmin();
  if (!me) return forbidden();
  const user = await prisma.user.findUnique({ where: { id: params.id } });
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (user.id === me.id) return NextResponse.json({ error: "Cannot delete yourself" }, { status: 400 });
  const ownerProblem = await deletionProblem(params.id, "admin");
  if (ownerProblem) return NextResponse.json({ error: ownerProblem }, { status: 409 });
  try {
    await prisma.user.delete({ where: { id: params.id } });
  } catch (e) {
    return deleteRefused(e);
  }
  await dropPersonalOrgOf(params.id);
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
