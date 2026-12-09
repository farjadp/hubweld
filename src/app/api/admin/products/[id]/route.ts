import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ensurePersonalOrg } from "@/lib/org";
import { requireAdmin, forbidden } from "@/lib/admin-guard";

const patchSchema = z.object({
  name: z.string().min(3).optional(),
  brand: z.string().optional(),
  sku: z.string().optional(),
  slug: z.string().min(2).regex(/^[a-z0-9-]+$/).optional(),
  categoryId: z.string().optional(),
  supplierId: z.string().optional(),
  priceCents: z.number().int().min(0).optional(),
  stock: z.number().int().min(0).optional(),
  imageUrl: z.string().optional(),
  description: z.string().optional(),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  featured: z.boolean().optional(),
});

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireAdmin();
  if (!me) return forbidden();

  const product = await prisma.product.findUnique({ where: { id: params.id } });
  if (!product) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const parsed = patchSchema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  if (parsed.data.slug && parsed.data.slug !== product.slug) {
    const dup = await prisma.product.findUnique({ where: { slug: parsed.data.slug } });
    if (dup) return NextResponse.json({ error: "Slug already in use" }, { status: 409 });
  }

  // Moving a product to another supplier moves it to that supplier's organization.
  const owner = parsed.data.supplierId && parsed.data.supplierId !== product.supplierId
    ? { organizationId: await ensurePersonalOrg(parsed.data.supplierId) }
    : {};
  await prisma.product.update({ where: { id: params.id }, data: { ...parsed.data, ...owner } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireAdmin();
  if (!me) return forbidden();

  const product = await prisma.product.findUnique({ where: { id: params.id } });
  if (!product) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.product.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}
