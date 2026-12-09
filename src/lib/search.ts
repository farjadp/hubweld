import type { Prisma } from "@prisma/client";
import { normalisePart } from "@/lib/parts";
import { prisma } from "@/lib/prisma";

/**
 * Case-insensitive text filter that works on both datasources.
 *
 * This project builds against two Prisma schemas: `schema.prisma` (SQLite,
 * local development) and `schema.prod.prisma` (PostgreSQL, Railway). They do
 * NOT behave the same for `contains`:
 *
 *   - SQLite  — `LIKE` is already case-insensitive for ASCII, and the SQLite
 *               connector does not support the `mode` argument at all.
 *   - Postgres — `contains` maps to case-SENSITIVE `LIKE`; matching needs
 *               `mode: "insensitive"` to become `ILIKE`.
 *
 * Without this helper, searching "arcforge" finds "ArcForge 210" in dev and
 * silently finds nothing in production — a bug that only ever appears after
 * deploy. Picking the shape from the live DATABASE_URL keeps one code path
 * correct on both.
 *
 * The return type is intentionally loose: the generated client only knows the
 * `mode` argument when it was generated from the Postgres schema.
 */
const isPostgres = /^postgres(ql)?:/i.test(process.env.DATABASE_URL ?? "");

export function contains(value: string): any {
  return isPostgres ? { contains: value, mode: "insensitive" } : { contains: value };
}


/** Name, brand, description or SKU contain the query. */
export function productTextMatch(q: string): Prisma.ProductWhereInput {
  return { OR: [{ name: contains(q) }, { brand: contains(q) }, { description: contains(q) }, { sku: contains(q) }] };
}

/**
 * The part number or an alternative part number equals or starts with the
 * normalised query ("4 075 177" finds "4,075,177"). Null for queries too
 * short to be a part number.
 */
export function productPartMatch(q: string): Prisma.ProductWhereInput | null {
  const key = normalisePart(q);
  if (key.length < 3) return null;
  return { OR: [{ partKey: { startsWith: key } }, { altPartKeys: { contains: `,${key}` } }] };
}

/**
 * One page of a product search, as ordered ids: part-number hits rank above
 * text hits (catalogue-parts §2). Without a query it is a plain ordered page.
 * `pageOf` turns the total into the page to show, so callers can clamp it.
 */
export async function searchProductIds(args: {
  where: Prisma.ProductWhereInput;
  q: string;
  pageOf: (total: number) => number;
  pageSize: number;
  orderBy: Prisma.ProductOrderByWithRelationInput[];
}): Promise<{ total: number; page: number; ids: string[] }> {
  const { where, q, pageOf, pageSize, orderBy } = args;
  if (!q) {
    const total = await prisma.product.count({ where });
    const page = pageOf(total);
    const rows = await prisma.product.findMany({ where, orderBy, skip: (page - 1) * pageSize, take: pageSize, select: { id: true } });
    return { total, page, ids: rows.map((r) => r.id) };
  }
  const part = productPartMatch(q);
  const text = productTextMatch(q);
  const any: Prisma.ProductWhereInput = { AND: [where, part ? { OR: [text, part] } : text] };
  const [total, partRows] = await Promise.all([
    prisma.product.count({ where: any }),
    part ? prisma.product.findMany({ where: { AND: [where, part] }, orderBy, take: 500, select: { id: true } }) : [],
  ]);
  const partIds = partRows.map((p) => p.id);
  const page = pageOf(total);
  const skip = (page - 1) * pageSize;
  const head = partIds.slice(skip, skip + pageSize);
  const restTake = pageSize - head.length;
  const rest = restTake > 0
    ? await prisma.product.findMany({
        where: { AND: [any, { id: { notIn: partIds } }] },
        orderBy,
        skip: Math.max(0, skip - partIds.length),
        take: restTake,
        select: { id: true },
      })
    : [];
  return { total, page, ids: [...head, ...rest.map((r) => r.id)] };
}

/** Rows fetched by id, back in the order of `ids`. */
export function inOrder<T extends { id: string }>(ids: string[], rows: T[]): T[] {
  const at = new Map(ids.map((id, i) => [id, i]));
  return rows.filter((r) => at.has(r.id)).sort((a, b) => at.get(a.id)! - at.get(b.id)!);
}
