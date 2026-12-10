import { normalisePart } from "@/lib/parts";
import type { Grid } from "@/lib/sheet";

/**
 * Bill-of-materials parsing (docs/specs/sourcing-v2.md §4). Pure: the same
 * code reads a paste box and an uploaded sheet, on the server and in tests.
 *
 * A line is `part number, quantity[, brand][, description]`. Pasted text may
 * be separated by tabs (copied from Excel), semicolons or commas.
 */

export const MAX_BOM_LINES = 200;

export type BomLine = {
  /** 1-based line or row number in what the buyer gave us. */
  row: number;
  partNumber: string;
  partKey: string;
  quantity: number;
  brand: string;
  description: string;
  /** Why the line cannot be used; it is shown, never silently dropped. */
  error?: string;
};

export type BomParse = { lines: BomLine[]; skippedHeader: boolean; tooMany: boolean };

const QTY_ALIASES = ["qty", "quantity", "qty required", "quantity required", "req qty", "required", "amount", "count", "units"];
const PART_ALIASES = ["part number", "part no", "part num", "part", "pn", "p n", "mpn", "manufacturer part number", "mfr part number", "part#", "item number", "item no", "sku"];
const BRAND_ALIASES = ["brand", "manufacturer", "make", "mfr", "mfg"];
const DESC_ALIASES = ["description", "desc", "item", "name", "details"];
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9#]+/g, " ").trim();

function toQuantity(raw: string): number | null {
  const t = raw.trim().replace(/[\s,]/g, "");
  if (!/^\d+(\.0+)?$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 1_000_000 ? n : null;
}

function line(row: number, cells: string[]): BomLine {
  const [partNumber = "", qty = "", brand = "", ...rest] = cells.map((c) => c.trim().replace(/\s+/g, " "));
  const description = rest.join(" ").trim();
  const quantity = toQuantity(qty);
  const out: BomLine = {
    row,
    partNumber: partNumber.slice(0, 120),
    partKey: normalisePart(partNumber),
    quantity: quantity ?? 0,
    brand: brand.slice(0, 120),
    description: description.slice(0, 300),
  };
  if (!out.partKey && out.description.length < 2) out.error = "Give a part number or a description.";
  else if (quantity === null) out.error = qty.trim() ? `"${qty.trim()}" is not a whole quantity.` : "Quantity missing.";
  return out;
}

/**
 * Split one pasted line. With commas, "4,075,177, 10" keeps the part number
 * whole: a comma followed by exactly three digits joins the number, as long
 * as a quantity still follows.
 */
function splitLine(text: string, delim: "\t" | ";" | ","): string[] {
  const raw = text.split(delim);
  if (delim !== ",") return raw;
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    let cell = raw[i];
    while (i + 2 < raw.length && /\d$/.test(cell) && /^\d{3}$/.test(raw[i + 1])) {
      cell += "," + raw[++i];
    }
    out.push(cell);
  }
  return out;
}

function looksLikeHeader(cells: string[]): boolean {
  const n = cells.map(norm);
  return n.some((c) => PART_ALIASES.includes(c)) || (n.some((c) => QTY_ALIASES.includes(c)) && toQuantity(cells[1] ?? "") === null);
}

export function parseBomText(text: string): BomParse {
  const rows = text.split(/\r?\n/).map((l, i) => ({ i: i + 1, l })).filter((r) => r.l.trim() !== "");
  const sample = rows.map((r) => r.l).join("\n");
  const delim = sample.includes("\t") ? "\t" : sample.includes(";") ? ";" : ",";
  let skippedHeader = false;
  if (rows.length && looksLikeHeader(splitLine(rows[0].l, delim))) {
    rows.shift();
    skippedHeader = true;
  }
  const tooMany = rows.length > MAX_BOM_LINES;
  return { lines: rows.slice(0, MAX_BOM_LINES).map((r) => line(r.i, splitLine(r.l, delim))), skippedHeader, tooMany };
}

/**
 * An uploaded sheet: columns found by header name, else taken in the
 * part, quantity, brand, description order.
 */
export function parseBomGrid(grid: Grid): BomParse {
  // Keep each row's real sheet number, so errors point at the right row.
  const rows = grid.map((cells, i) => ({ n: i + 1, cells })).filter((r) => r.cells.some((c) => c.trim() !== ""));
  if (rows.length === 0) return { lines: [], skippedHeader: false, tooMany: false };
  const header = rows[0].cells.map(norm);
  const find = (aliases: string[]) => header.findIndex((h) => aliases.includes(h));
  const cols = { part: find(PART_ALIASES), qty: find(QTY_ALIASES), brand: find(BRAND_ALIASES), desc: find(DESC_ALIASES) };
  const hasHeader = cols.part >= 0 || cols.qty >= 0;
  const body = hasHeader ? rows.slice(1) : rows;
  const pick = (r: string[], i: number) => (i >= 0 ? r[i] ?? "" : "");
  const tooMany = body.length > MAX_BOM_LINES;
  const lines = body
    .slice(0, MAX_BOM_LINES)
    .map((r) => line(r.n, hasHeader ? [pick(r.cells, cols.part), pick(r.cells, cols.qty), pick(r.cells, cols.brand), pick(r.cells, cols.desc)] : r.cells));
  return { lines, skippedHeader: hasHeader, tooMany };
}

/** What a buyer decided for one line. */
export const BOM_ACTIONS = ["BUY", "ASK_MATCHED", "ASK_ALL", "SKIP"] as const;
export type BomAction = (typeof BOM_ACTIONS)[number];

/** The description a request line gets from a BOM line (at least 2 characters). */
export function bomDescription(l: { partNumber: string; brand: string; description: string }): string {
  return (l.description || [l.brand, l.partNumber].filter(Boolean).join(" ") || l.partNumber || "Part").slice(0, 300).padEnd(2, ".");
}
