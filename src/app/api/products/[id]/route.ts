import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, ownedBy, sellProblem, AWAITING_SELLER_APPROVAL } from "@/lib/org";
import type { CurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { toProductSummary } from "@/lib/api-dto";
import { hiddenUserIds } from "@/lib/blocks";
import type { ProductDetail } from "@/lib/api-types";
import { partColumns, partInput, stripUndefined } from "@/lib/parts";
import { CURRENCIES } from "@/lib/currency";

const patchSchema = z.object({
  name: z.string().min(3).optional(),
  brand: z.string().optional(),
  sku: z.string().optional(),
  slug: z.string().min(2).regex(/^[a-z0-9-]+$/).optional(),
  categoryId: z.string().optional(),
  priceCents: z.number().int().min(0).optional(),
  currency: z.enum(CURRENCIES).optional(),
  stock: z.number().int().min(0).optional(),
  imageUrl: z.string().optional(),
  description: z.string().optional(),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  featured: z.boolean().optional(),
}).merge(partInput.partial());

/**
 * A product may be changed by members of its organization who hold SELL, and
 * by platform admins. Anyone else gets 404, as if it did not exist.
 */
async function ownerCheck(id: string, me: CurrentUser) {
  const p = await prisma.product.findUnique({ where: { id } });
  if (!p) return { error: "Not found", status: 404 as const };
  if (me.role === "ADMIN") return { product: p };
  const org = await actingOrg(me);
  if (!ownedBy(org, p.organizationId)) return { error: "Not found", status: 404 as const };
  const denied = sellProblem(org);
  if (denied) return { response: denied };
  return { product: p, org };
}

export const dynamic = "force-dynamic";

/**
 * One product, by id or by slug. Drafts and archived items are visible only to
 * their supplier and to admins — the same rule as the /shop/p page, which 404s
 * anything not ACTIVE.
 */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const p = await prisma.product.findFirst({
    where: { OR: [{ id: params.id }, { slug: params.id }] },
    include: { supplier: { include: { supplierProfile: true } }, category: true },
  });
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const me = await getCurrentUser();
  if (p.status !== "ACTIVE") {
    if (!me || (me.role !== "ADMIN" && !ownedBy(await actingOrg(me), p.organizationId))) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }
  if ((await hiddenUserIds(me?.id)).includes(p.supplierId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const related = await prisma.product.findMany({
    where: { categoryId: p.categoryId, status: "ACTIVE", NOT: { id: p.id } },
    take: 4,
  });

  const body: ProductDetail = {
    ...toProductSummary(p),
    sku: p.sku,
    description: p.description,
    status: p.status as ProductDetail["status"],
    altPartNumbers: p.altPartNumbers ? p.altPartNumbers.split("; ") : [],
    warrantyMonths: p.warrantyMonths,
    datasheetUrl: p.datasheetUrl,
    gtin: p.gtin,
    weightGrams: p.weightGrams,
    countryOfOrigin: p.countryOfOrigin,
    category: { id: p.category.id, slug: p.category.slug, name: p.category.name },
    supplier: {
      id: p.supplierId,
      name: p.supplier.supplierProfile?.businessName || p.supplier.name,
      city: p.supplier.city,
      approved: !!p.supplier.supplierProfile?.approved,
      description: p.supplier.supplierProfile?.description ?? "",
    },
    related: related.map(toProductSummary),
  };
  return NextResponse.json(body);
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const check = await ownerCheck(params.id, me);
  if ("response" in check && check.response) return check.response;
  if ("error" in check) return NextResponse.json({ error: check.error }, { status: check.status });
  const parsed = patchSchema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  // Publishing waits for approval; products already live stay live (grandfathered).
  if (parsed.data.status === "ACTIVE" && check.product.status !== "ACTIVE" && "org" in check && check.org && !check.org.supplierApproved) {
    return NextResponse.json({ error: AWAITING_SELLER_APPROVAL }, { status: 403 });
  }
  if (parsed.data.slug && parsed.data.slug !== check.product.slug) {
    const dup = await prisma.product.findUnique({ where: { slug: parsed.data.slug } });
    if (dup) return NextResponse.json({ error: "Slug already in use" }, { status: 409 });
  }
  const { partNumber, altPartNumbers, condition, leadTimeDays, warrantyMonths, datasheetUrl, gtin, weightGrams, countryOfOrigin, ...base } = parsed.data;
  const parts = partColumns({ partNumber, altPartNumbers, condition, leadTimeDays, warrantyMonths, datasheetUrl, gtin, weightGrams, countryOfOrigin });
  await prisma.product.update({ where: { id: params.id }, data: { ...base, ...stripUndefined(parts) } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const check = await ownerCheck(params.id, me);
  if ("response" in check && check.response) return check.response;
  if ("error" in check) return NextResponse.json({ error: check.error }, { status: check.status });
  await prisma.product.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}
