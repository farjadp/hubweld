/**
 * Inventory import (docs/specs/catalogue-parts.md §3): upload, map columns,
 * preview (dry run), apply in chunks.
 *
 * The preview and the apply run the same analysis over the same stored file,
 * so the counts the supplier saw are the counts that apply produces (unless
 * the catalogue changed in between, which the apply then reflects).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Prisma, Product } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { CONDITIONS, normalisePart, partColumns, partInput, type Condition } from "@/lib/parts";
import { readSheet, SheetError, type Grid } from "@/lib/sheet";
import { CURRENCIES, isCurrency } from "@/lib/currency";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 5_000;
export const CHUNK = 200;
const MAX_STORED_ERRORS = 1_000;

// ---------- private file storage ----------

/**
 * Import files hold a supplier's prices, so they are kept outside the served
 * uploads folder: IMPORT_DIR, else beside UPLOAD_DIR (on Railway
 * /app/data/imports), else .data/imports locally.
 */
export function importDir(): string {
  if (process.env.IMPORT_DIR) return process.env.IMPORT_DIR;
  if (process.env.UPLOAD_DIR) return join(process.env.UPLOAD_DIR, "..", "imports");
  return join(process.cwd(), ".data", "imports");
}

export async function storeImportFile(buf: Buffer, kind: "xlsx" | "csv"): Promise<string> {
  const dir = importDir();
  await mkdir(dir, { recursive: true });
  const name = `${randomUUID()}.${kind}`;
  await writeFile(join(dir, name), buf);
  return name;
}

export async function loadImportFile(name: string): Promise<Grid> {
  if (!/^[0-9a-f-]{36}\.(xlsx|csv)$/.test(name)) throw new SheetError("Import file not found.");
  return readSheet(await readFile(join(importDir(), name)));
}

// ---------- fields and column mapping ----------

export type Field =
  | "sku" | "partNumber" | "name" | "description" | "brand" | "price" | "stock" | "category"
  | "condition" | "altPartNumbers" | "leadTimeDays" | "warrantyMonths" | "datasheetUrl" | "gtin"
  | "weightGrams" | "countryOfOrigin" | "currency" | "imageUrl";

export const FIELDS: Array<{ key: Field; label: string; aliases: string[] }> = [
  { key: "partNumber", label: "Part number", aliases: ["part number", "part no", "part num", "part", "pn", "p n", "mpn", "manufacturer part number", "mfr part number", "mfg part number", "part#"] },
  { key: "sku", label: "SKU", aliases: ["sku", "your sku", "item code", "item number", "item no", "stock code", "article number"] },
  { key: "name", label: "Name", aliases: ["name", "product name", "title", "product", "item name"] },
  { key: "description", label: "Description", aliases: ["description", "desc", "details", "long description"] },
  { key: "brand", label: "Brand", aliases: ["brand", "manufacturer", "make", "mfr", "mfg", "vendor"] },
  { key: "price", label: "Price", aliases: ["price", "unit price", "price cad", "sell price", "list price"] },
  { key: "stock", label: "Stock", aliases: ["stock", "qty", "quantity", "on hand", "qty on hand", "available", "qty available", "inventory"] },
  { key: "category", label: "Category", aliases: ["category", "category slug", "product category", "type"] },
  { key: "condition", label: "Condition", aliases: ["condition", "state"] },
  { key: "altPartNumbers", label: "Alternative part numbers", aliases: ["alt part numbers", "alternative part numbers", "alternates", "alt pn", "alt part number", "cross reference", "superseded by", "alternative part number"] },
  { key: "leadTimeDays", label: "Lead time (days)", aliases: ["lead time", "lead time days", "ships in", "ships in days", "lead days"] },
  { key: "warrantyMonths", label: "Warranty (months)", aliases: ["warranty", "warranty months"] },
  { key: "datasheetUrl", label: "Datasheet link", aliases: ["datasheet", "datasheet url", "data sheet", "spec sheet", "datasheet link"] },
  { key: "gtin", label: "GTIN", aliases: ["gtin", "ean", "upc", "barcode", "ean13"] },
  { key: "weightGrams", label: "Weight (g)", aliases: ["weight g", "weight grams", "weight", "weight gram"] },
  { key: "countryOfOrigin", label: "Country of origin", aliases: ["country of origin", "origin", "coo", "made in"] },
  { key: "currency", label: "Currency", aliases: ["currency", "ccy"] },
  { key: "imageUrl", label: "Image link", aliases: ["image", "image url", "photo", "picture", "image link"] },
];

/** field → header text, as the supplier's file names it. Stored by name so it can be remembered. */
export type Mapping = Partial<Record<Field, string>>;

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9#]+/g, " ").trim();

/**
 * Match headers to fields: a remembered mapping first (where its header is in
 * this file), then exact field names, then aliases. Each header is used once.
 */
export function autoMap(headers: string[], remembered: Mapping = {}): Mapping {
  const byNorm = new Map(headers.map((h) => [norm(h), h]));
  const used = new Set<string>();
  const out: Mapping = {};
  for (const f of FIELDS) {
    const h = remembered[f.key];
    if (h && headers.includes(h) && !used.has(h)) { out[f.key] = h; used.add(h); }
  }
  for (const pass of ["key", "alias"] as const) {
    for (const f of FIELDS) {
      if (out[f.key]) continue;
      const names = pass === "key" ? [norm(f.key), norm(f.key.replace(/([A-Z])/g, " $1"))] : f.aliases.map(norm);
      for (const n of names) {
        const h = byNorm.get(n);
        if (h && !used.has(h)) { out[f.key] = h; used.add(h); break; }
      }
    }
  }
  return out;
}

/** What the mapping lacks before a preview can run. */
export function mappingProblems(m: Mapping): string[] {
  const out: string[] = [];
  if (!m.partNumber && !m.sku) out.push("Map a part number or SKU column.");
  if (!m.name && !m.description) out.push("Map a name or description column.");
  for (const f of ["brand", "price", "stock", "category"] as const) if (!m[f]) out.push(`Map the ${f} column.`);
  return out;
}

// ---------- cell parsing ----------

export function parsePrice(raw: string): number | null {
  let s = raw.replace(/\s/g, "").replace(/^(CAD|C\$|\$|CA\$)/i, "").replace(/(CAD)$/i, "");
  if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", "."); // 49,50
  else s = s.replace(/,(?=\d{3}(\D|$))/g, ""); // 1,234.50
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents <= 1_000_000_000 ? cents : null;
}

function parseInt0(raw: string, max: number): number | null {
  const s = raw.replace(/[\s,]/g, "");
  if (!/^\d+(\.0+)?$/.test(s)) return null;
  const n = Number(s);
  return n <= max ? n : null;
}

const CONDITION_ALIASES: Record<string, Condition> = {
  NEW: "NEW", BRAND_NEW: "NEW",
  NEW_SURPLUS: "NEW_SURPLUS", SURPLUS: "NEW_SURPLUS", NOS: "NEW_SURPLUS", NEW_OLD_STOCK: "NEW_SURPLUS",
  NEW_OPEN_BOX: "NEW_OPEN_BOX", OPEN_BOX: "NEW_OPEN_BOX",
  REFURBISHED: "REFURBISHED", REFURB: "REFURBISHED", RECONDITIONED: "REFURBISHED",
  USED_TESTED: "USED_TESTED", TESTED: "USED_TESTED",
  USED: "USED",
  FOR_PARTS: "FOR_PARTS", PARTS: "FOR_PARTS", AS_IS: "FOR_PARTS", PARTS_ONLY: "FOR_PARTS",
};

export function parseCondition(raw: string): Condition | null {
  const k = raw.toUpperCase().replace(/[^A-Z]+/g, "_").replace(/^_|_$/g, "");
  return CONDITION_ALIASES[k] ?? ((CONDITIONS as readonly string[]).includes(k) ? (k as Condition) : null);
}

type Category = { id: string; slug: string; name: string; parentName: string | null };

function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}

export class CategoryIndex {
  private bySlug = new Map<string, Category>();
  private byName = new Map<string, Category[]>();
  constructor(private all: Category[]) {
    for (const c of all) {
      this.bySlug.set(c.slug.toLowerCase(), c);
      const k = norm(c.name);
      this.byName.set(k, [...(this.byName.get(k) ?? []), c]);
    }
  }
  /** By slug, by "Parent > Child", or by a name that only one category has. */
  find(raw: string): Category | null {
    const s = raw.trim();
    const bySlug = this.bySlug.get(s.toLowerCase());
    if (bySlug) return bySlug;
    const parts = s.split(/\s*(?:>|→|\/|»)\s*/).filter(Boolean);
    const leaf = this.byName.get(norm(parts[parts.length - 1] ?? ""));
    if (!leaf) return null;
    if (parts.length > 1) return leaf.find((c) => c.parentName && norm(c.parentName) === norm(parts[parts.length - 2])) ?? null;
    return leaf.length === 1 ? leaf[0] : null;
  }
  /** Up to three slugs: categories sharing words with the input first, then close spellings. */
  near(raw: string): string[] {
    const q = norm(raw);
    const words = new Set(q.split(" ").filter((w) => w.length > 2));
    return this.all
      .map((c) => {
        const name = norm(c.name);
        const shared = name.split(" ").filter((w) => words.has(w)).length;
        const d = Math.min(levenshtein(q, name), levenshtein(q, c.slug.replace(/-/g, " ")));
        return { c, shared, d };
      })
      .filter((x) => x.shared > 0 || x.d <= Math.max(3, q.length / 3))
      .sort((a, b) => b.shared - a.shared || a.d - b.d)
      .slice(0, 3)
      .map((x) => x.c.slug);
  }
}

// ---------- analysis ----------

export type RowAction = "create" | "update" | "unchanged" | "error";
export type CellError = { row: number; column: string; message: string };

export type RowResult = {
  /** Row number as the supplier sees it in the spreadsheet (header is row 1). */
  row: number;
  action: RowAction;
  productId?: string;
  name: string;
  partNumber: string;
  sku: string;
  errors: CellError[];
  /** Columns to write; only for create and update. */
  data?: Prisma.ProductUncheckedUpdateInput & { name?: string };
  changed?: string[];
};

export type Analysis = {
  rows: RowResult[];
  counts: { total: number; create: number; update: number; unchanged: number; error: number };
  mappingProblems: string[];
};

type Existing = Pick<Product,
  "id" | "sku" | "partKey" | "partNumber" | "altPartNumbers" | "name" | "description" | "brand" | "priceCents" | "stock" |
  "categoryId" | "condition" | "currency" | "leadTimeDays" | "warrantyMonths" | "datasheetUrl" | "gtin" | "weightGrams" | "countryOfOrigin" | "imageUrl">;

const COMPARE: Array<keyof Existing> = [
  "partNumber", "altPartNumbers", "name", "description", "brand", "priceCents", "stock", "categoryId", "condition",
  "leadTimeDays", "warrantyMonths", "datasheetUrl", "gtin", "weightGrams", "countryOfOrigin", "imageUrl", "sku", "currency",
];

/** The supplier's own catalogue, indexed the way rows are matched. */
async function catalogueOf(orgId: string) {
  const products = await prisma.product.findMany({
    where: { organizationId: orgId, status: { not: "ARCHIVED" } },
    select: Object.fromEntries([...COMPARE, "id", "partKey"].map((k) => [k, true])) as Record<keyof Existing, true>,
    orderBy: { createdAt: "asc" },
  });
  const bySku = new Map<string, Existing>();
  const byPart = new Map<string, Existing>();
  for (const p of products as Existing[]) {
    if (p.sku && !bySku.has(p.sku.toLowerCase())) bySku.set(p.sku.toLowerCase(), p);
    const k = `${p.partKey}|${p.condition}`;
    if (p.partKey && !byPart.has(k)) byPart.set(k, p);
  }
  return { bySku, byPart };
}

export async function categoryIndex(): Promise<CategoryIndex> {
  const cats = await prisma.productCategory.findMany({ select: { id: true, slug: true, name: true, parent: { select: { name: true } } } });
  return new CategoryIndex(cats.map((c) => ({ id: c.id, slug: c.slug, name: c.name, parentName: c.parent?.name ?? null })));
}

const optionalChecks = partInput.shape;

/**
 * Classify every data row as create, update, unchanged or error. Touches
 * nothing. `grid[0]` is the header row.
 */
export async function analyse(orgId: string, grid: Grid, mapping: Mapping): Promise<Analysis> {
  const problems = mappingProblems(mapping);
  const header = grid[0] ?? [];
  const col = Object.fromEntries(
    Object.entries(mapping).map(([f, h]) => [f, header.indexOf(h as string)]).filter(([, i]) => (i as number) >= 0)
  ) as Partial<Record<Field, number>>;
  const counts = { total: 0, create: 0, update: 0, unchanged: 0, error: 0 };
  if (problems.length) return { rows: [], counts: { ...counts, total: Math.max(0, grid.length - 1) }, mappingProblems: problems };

  const [{ bySku, byPart }, cats] = await Promise.all([catalogueOf(orgId), categoryIndex()]);
  const seen = new Map<string, number>();
  const rows: RowResult[] = [];

  for (let i = 1; i < grid.length; i++) {
    const cells = grid[i];
    if (!cells.some((c) => c.trim())) continue; // blank line
    const rowNo = i + 1;
    const get = (f: Field) => (col[f] !== undefined ? (cells[col[f]!] ?? "").trim() : undefined);
    const errors: CellError[] = [];
    const fail = (f: Field, message: string) => errors.push({ row: rowNo, column: mapping[f] ?? f, message });
    const data: Record<string, unknown> = {};

    const sku = get("sku") ?? "";
    const partNumber = get("partNumber") ?? "";
    if (!sku && !partNumber) fail(mapping.partNumber ? "partNumber" : "sku", "Needs a part number or SKU.");
    if (sku.length > 80) fail("sku", "SKU is longer than 80 characters.");
    if (partNumber.length > 80) fail("partNumber", "Part number is longer than 80 characters.");
    if (col.sku !== undefined) data.sku = sku;
    if (col.partNumber !== undefined) data.partNumber = partNumber;

    const name = get("name") || (get("description") ?? "").split(/\r?\n/)[0].slice(0, 200);
    if (!name) fail(mapping.name ? "name" : "description", "Needs a name.");
    else if (name.length < 3) fail(mapping.name ? "name" : "description", "Name is shorter than 3 characters.");
    else data.name = name.slice(0, 200);
    if (col.description !== undefined) data.description = (get("description") ?? "").slice(0, 10_000);

    const brand = get("brand") ?? "";
    if (!brand) fail("brand", "Needs a brand.");
    else data.brand = brand.slice(0, 120);

    const price = parsePrice(get("price") ?? "");
    if (price === null) fail("price", `"${get("price")}" is not a price.`);
    else data.priceCents = price;

    const stock = parseInt0(get("stock") ?? "", 10_000_000);
    if (stock === null) fail("stock", `"${get("stock")}" is not a whole number.`);
    else data.stock = stock;

    const catRaw = get("category") ?? "";
    const cat = catRaw ? cats.find(catRaw) : null;
    if (!catRaw) fail("category", "Needs a category.");
    else if (!cat) {
      const near = cats.near(catRaw);
      fail("category", `Unknown category "${catRaw}".${near.length ? ` Did you mean ${near.join(", ")}?` : ""}`);
    } else data.categoryId = cat.id;

    let condition: Condition = "NEW";
    const condRaw = get("condition");
    if (condRaw) {
      const c = parseCondition(condRaw);
      if (!c) fail("condition", `Unknown condition "${condRaw}". Use one of ${CONDITIONS.join(", ")}.`);
      else { condition = c; data.condition = c; }
    } else if (col.condition !== undefined) data.condition = "NEW";

    // The listing currency; a new product without one gets the company default.
    const currency = get("currency");
    if (currency) {
      const c = currency.toUpperCase().replace(/[^A-Z]/g, "");
      if (isCurrency(c)) data.currency = c;
      else fail("currency", `Unknown currency "${currency}". Use one of ${CURRENCIES.join(", ")}.`);
    }

    const optional: Array<[Field, (s: string) => unknown]> = [
      ["altPartNumbers", (s) => s],
      ["leadTimeDays", (s) => parseInt0(s, 365) ?? NaN],
      ["warrantyMonths", (s) => parseInt0(s, 120) ?? NaN],
      ["datasheetUrl", (s) => s],
      ["gtin", (s) => s.replace(/\s/g, "")],
      ["weightGrams", (s) => (s ? parseInt0(s, 10_000_000) ?? NaN : null)],
      ["countryOfOrigin", (s) => s],
      ["imageUrl", (s) => s],
    ];
    for (const [f, conv] of optional) {
      const raw = get(f);
      if (raw === undefined) continue;
      // An empty lead time or warranty leaves the value as it is (0 for a new product).
      if (raw === "" && (f === "leadTimeDays" || f === "warrantyMonths")) continue;
      const v = conv(raw);
      if (f === "imageUrl") {
        if (raw && !/^https:\/\/\S+$/i.test(raw)) fail(f, "Use an https:// image link.");
        else data.imageUrl = raw;
        continue;
      }
      const check = (optionalChecks as Record<string, { safeParse: (x: unknown) => { success: boolean; data?: unknown; error?: { issues: { message: string }[] } } }>)[f];
      const r = check.safeParse(v);
      if (!r.success) fail(f, Number.isNaN(v) ? `"${raw}" is not a valid number here.` : r.error!.issues[0].message);
      else data[f] = r.data;
    }

    // Keys and display values for part numbers, computed here as everywhere else.
    Object.assign(data, partColumns({
      ...(data.partNumber !== undefined ? { partNumber: data.partNumber as string } : {}),
      ...(data.altPartNumbers !== undefined ? { altPartNumbers: data.altPartNumbers as string } : {}),
    }));

    // Match: by SKU when the row has one, else by part number and condition.
    const key = sku ? `sku:${sku.toLowerCase()}` : `pn:${normalisePart(partNumber)}|${condition}`;
    const match = sku ? bySku.get(sku.toLowerCase()) : byPart.get(`${normalisePart(partNumber)}|${condition}`);
    if (seen.has(key)) fail(sku ? "sku" : "partNumber", `Same product as row ${seen.get(key)}.`);
    else seen.set(key, rowNo);

    const base = { row: rowNo, name, partNumber, sku, errors };
    if (errors.length) {
      rows.push({ ...base, action: "error", productId: match?.id });
      counts.error++;
    } else if (!match) {
      rows.push({ ...base, action: "create", data: data as RowResult["data"] });
      counts.create++;
    } else {
      const changed = COMPARE.filter((k) => k in data && data[k] !== undefined && (data[k] ?? null) !== (match[k] ?? null));
      if (!changed.length) {
        rows.push({ ...base, action: "unchanged", productId: match.id });
        counts.unchanged++;
      } else {
        const upd = Object.fromEntries(changed.map((k) => [k, data[k]]));
        if (changed.includes("partNumber")) upd.partKey = data.partKey;
        if (changed.includes("altPartNumbers")) upd.altPartKeys = data.altPartKeys;
        rows.push({ ...base, action: "update", productId: match.id, data: upd as RowResult["data"], changed });
        counts.update++;
      }
    }
    counts.total++;
  }
  return { rows, counts, mappingProblems: [] };
}

export function rowErrors(rows: RowResult[]): CellError[] {
  return rows.flatMap((r) => r.errors).slice(0, MAX_STORED_ERRORS);
}

/** The grid of a stored file, with the file's limits enforced. */
export async function gridOf(fileName: string): Promise<Grid> {
  const grid = await loadImportFile(fileName);
  checkGrid(grid);
  return grid;
}

export function checkGrid(grid: Grid): void {
  if (grid.length < 2) throw new SheetError("The file has no rows under the header.");
  if (grid.length - 1 > MAX_ROWS) throw new SheetError(`The file has ${grid.length - 1} rows; the limit is ${MAX_ROWS.toLocaleString("en-CA")}. Split it into smaller files.`);
}

// ---------- apply ----------

function slugBase(r: RowResult): string {
  const d = r.data as Record<string, string>;
  return `${d.brand ?? ""} ${d.name ?? ""} ${d.partNumber ?? ""}`
    .toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "product";
}

export type ApplyResult = { created: number; updated: number; unchanged: number; failed: number; zeroed: number; errors: CellError[] };

/**
 * Write the rows in chunks of CHUNK, each in its own transaction, so one bad
 * chunk does not undo the rest. Rows of a failed chunk are reported, not lost.
 */
export async function applyRows(args: {
  orgId: string;
  supplierId: string;
  batchId: string;
  analysis: Analysis;
  publish: boolean;
  zeroMissing: boolean;
}): Promise<ApplyResult> {
  const { orgId, supplierId, batchId, analysis, publish, zeroMissing } = args;
  const errors: CellError[] = rowErrors(analysis.rows);
  let created = 0, updated = 0, failed = analysis.counts.error;
  const writes = analysis.rows.filter((r) => r.action === "create" || r.action === "update");
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { defaultCurrency: true } });
  const defaultCurrency = isCurrency(org?.defaultCurrency) ? org!.defaultCurrency : "CAD";
  const takenSlugs = new Set<string>();

  for (let i = 0; i < writes.length; i += CHUNK) {
    const chunk = writes.slice(i, i + CHUNK);
    // Slugs for the chunk's new products, unique against the catalogue and this batch.
    const bases = chunk.filter((r) => r.action === "create").map(slugBase);
    const clashing = new Set(
      (await prisma.product.findMany({ where: { OR: [...new Set(bases)].map((b) => ({ slug: { startsWith: b } })) }, select: { slug: true } })).map((p) => p.slug)
    );
    const slugFor = (r: RowResult) => {
      const b = slugBase(r);
      let s = b;
      for (let n = 2; clashing.has(s) || takenSlugs.has(s); n++) s = `${b}-${n}`;
      takenSlugs.add(s);
      return s;
    };
    try {
      await prisma.$transaction(async (tx) => {
        for (const r of chunk) {
          if (r.action === "create") {
            const d = r.data as Record<string, unknown>;
            await tx.product.create({
              data: {
                currency: defaultCurrency,
                ...(d as object),
                name: d.name as string,
                slug: slugFor(r),
                categoryId: d.categoryId as string,
                priceCents: d.priceCents as number,
                stock: d.stock as number,
                status: publish ? "ACTIVE" : "DRAFT",
                supplierId,
                organizationId: orgId,
                importBatchId: batchId,
              },
            });
          } else {
            await tx.product.update({ where: { id: r.productId }, data: { ...(r.data as object), importBatchId: batchId } });
          }
        }
      });
      created += chunk.filter((r) => r.action === "create").length;
      updated += chunk.filter((r) => r.action === "update").length;
    } catch (e) {
      failed += chunk.length;
      const message = `Not saved: rows ${chunk[0].row}–${chunk[chunk.length - 1].row} failed together (${e instanceof Error ? e.message.split("\n").pop() : "error"}).`;
      for (const r of chunk) if (errors.length < MAX_STORED_ERRORS) errors.push({ row: r.row, column: "", message });
    }
  }

  let zeroed = 0;
  if (zeroMissing && failed === 0) {
    // Only this organization's products, and only when every row was saved:
    // a half-applied file must not zero stock it failed to write.
    const inFile = new Set(analysis.rows.map((r) => r.productId).filter(Boolean) as string[]);
    const touched = await prisma.product.findMany({ where: { importBatchId: batchId }, select: { id: true } });
    for (const t of touched) inFile.add(t.id);
    const res = await prisma.product.updateMany({
      where: { organizationId: orgId, status: { in: ["ACTIVE", "DRAFT"] }, stock: { gt: 0 }, id: { notIn: [...inFile] } },
      data: { stock: 0 },
    });
    zeroed = res.count;
  }
  return { created, updated, unchanged: analysis.counts.unchanged, failed, zeroed, errors };
}

/** The template a supplier fills in: columns, one sample row, and the lists of valid values. */
export async function templateSheets(): Promise<Array<{ name: string; rows: Grid }>> {
  const cats = await prisma.productCategory.findMany({ include: { parent: true }, orderBy: [{ parentId: "asc" }, { sortOrder: "asc" }] });
  return [
    {
      name: "Products",
      rows: [
        ["part_number", "sku", "name", "description", "brand", "price", "stock", "category", "condition", "alt_part_numbers", "lead_time_days", "warranty_months", "datasheet_url", "gtin", "weight_grams", "country_of_origin", "currency", "image_url"],
        ["4,075,177", "FR-LINER-4075", "Torch liner 4.5 m", "Steel liner for 0.8-1.0 mm wire", "Fronius", "49.50", "12", cats.find((c) => c.parentId)?.slug ?? "", "NEW", "42,0001,1234", "0", "6", "", "", "450", "AT", "CAD", ""],
      ],
    },
    { name: "Categories", rows: [["category (use this)", "name", "group"], ...cats.map((c) => [c.slug, c.name, c.parent?.name ?? ""])] },
    { name: "Conditions", rows: [["condition"], ...CONDITIONS.map((c) => [c])] },
  ];
}
