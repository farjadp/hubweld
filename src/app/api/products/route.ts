import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, sellProblem, AWAITING_SELLER_APPROVAL } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { inOrder, searchProductIds } from "@/lib/search";
import { hiddenUserIds } from "@/lib/blocks";
import { pageParam, toProductSummary } from "@/lib/api-dto";
import type { Paged, ProductSummary } from "@/lib/api-types";
import { partColumns, partInput, stripUndefined } from "@/lib/parts";
import { asCurrency, CURRENCIES } from "@/lib/currency";

const schema = z.object({
  name: z.string().min(3),
  brand: z.string().default(""),
  sku: z.string().default(""),
  slug: z.string().min(2).regex(/^[a-z0-9-]+$/, "Slug must be lowercase letters, numbers, and dashes"),
  categoryId: z.string().min(1),
  priceCents: z.number().int().min(0),
  /** Listing currency; the organization's default when absent. */
  currency: z.enum(CURRENCIES).optional(),
  stock: z.number().int().min(0),
  imageUrl: z.string().default(""),
  description: z.string().default(""),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).default("ACTIVE"),
  featured: z.boolean().default(false),
}).merge(partInput.partial());

export const dynamic = "force-dynamic";

const PAGE_SIZE = 24;

/**
 * Active catalogue, same filter and ordering as /shop.
 * `?q=` searches part numbers (ranked first), name, brand, description and SKU; `?category=<slug>` includes the
 * category's subcategories; `?featured=1` returns featured items only.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const categorySlug = url.searchParams.get("category")?.trim() ?? "";
  const featuredOnly = url.searchParams.get("featured") === "1";

  let categoryIds: string[] | null = null;
  if (categorySlug) {
    const cat = await prisma.productCategory.findUnique({ where: { slug: categorySlug }, include: { children: { select: { id: true } } } });
    if (!cat) return NextResponse.json({ items: [], page: 1, pageCount: 1, total: 0 } satisfies Paged<ProductSummary>);
    categoryIds = [cat.id, ...cat.children.map((c) => c.id)];
  }

  const hidden = await hiddenUserIds((await getCurrentUser())?.id);
  const where = {
    status: "ACTIVE",
    ...(hidden.length ? { supplierId: { notIn: hidden } } : {}),
    ...(featuredOnly ? { featured: true } : {}),
    ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
  };

  const found = await searchProductIds({
    where,
    q,
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
    pageSize: PAGE_SIZE,
    pageOf: (total) => pageParam(url, Math.max(1, Math.ceil(total / PAGE_SIZE))),
  });
  const { total, page } = found;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const products = inOrder(found.ids, await prisma.product.findMany({ where: { id: { in: found.ids } } }));

  const body: Paged<ProductSummary> = { items: products.map(toProductSummary), page, pageCount, total };
  return NextResponse.json(body);
}

export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const org = await actingOrg(me);
  if (me.role !== "ADMIN") {
    const denied = sellProblem(org);
    if (denied) return denied;
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  const dup = await prisma.product.findUnique({ where: { slug: parsed.data.slug } });
  if (dup) return NextResponse.json({ error: "Slug already in use" }, { status: 409 });
  const cat = await prisma.productCategory.findUnique({ where: { id: parsed.data.categoryId } });
  if (!cat) return NextResponse.json({ error: "Invalid category" }, { status: 400 });
  // An unapproved supplier builds its catalogue as drafts; publishing waits
  // for approval (docs/specs/organizations.md §4).
  const held = me.role !== "ADMIN" && !org.supplierApproved && parsed.data.status === "ACTIVE";
  const { partNumber, altPartNumbers, condition, leadTimeDays, warrantyMonths, datasheetUrl, gtin, weightGrams, countryOfOrigin, ...base } = parsed.data;
  const parts = partColumns({ partNumber, altPartNumbers, condition, leadTimeDays, warrantyMonths, datasheetUrl, gtin, weightGrams, countryOfOrigin });
  const currency = base.currency ?? asCurrency((await prisma.organization.findUnique({ where: { id: org.orgId }, select: { defaultCurrency: true } }))?.defaultCurrency);
  const product = await prisma.product.create({
    data: { ...base, currency, ...stripUndefined(parts), status: held ? "DRAFT" : base.status, supplierId: me.id, organizationId: org.orgId },
  });
  return NextResponse.json({ id: product.id, status: product.status, ...(held ? { notice: AWAITING_SELLER_APPROVAL } : {}) });
}
