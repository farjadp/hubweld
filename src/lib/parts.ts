/**
 * Part numbers and listing condition (docs/specs/catalogue-parts.md §2).
 *
 * Buyers type part numbers every way they are printed: "4,075,177",
 * "4 075 177", "4075177". Everything is matched on one normalised key, made
 * here and only here (the BOM matcher in sourcing v2 uses the same function).
 * Keys sent by a client are never trusted.
 */

import { z } from "zod";

/** "4,075,177" → "4075177": upper-case, letters and digits only. */
export function normalisePart(raw: string): string {
  return raw.normalize("NFKD").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Alternative part numbers, cleaned for display and keyed for search. Accepts
 * a list or one string separated by semicolons, new lines or commas; a comma
 * between two digits ("4,075,177") is part of the number, not a separator.
 */
export function partList(input: string | string[]): string[] {
  const items = Array.isArray(input) ? input : splitParts(input);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const v = raw.trim().replace(/\s+/g, " ");
    const k = normalisePart(v);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out.slice(0, 20);
}

function splitParts(s: string): string[] {
  // A comma between two digits belongs to the number ("4,075,177",
  // Fronius "42,0001,1234"); only other commas separate the list.
  return s.replace(/(\d),(?=\d)/g, "$1\u0000").split(/[;,\n]+/).map((p) => p.replace(/\u0000/g, ","));
}

/**
 * Stored keys are wrapped in commas (",K1,K2,") so a key can be matched
 * exactly (",K,") or by prefix (",K") with a plain `contains`.
 */
export function keyList(parts: string[]): string {
  const keys = parts.map(normalisePart).filter(Boolean);
  return keys.length ? `,${keys.join(",")},` : "";
}

export const CONDITIONS = ["NEW", "NEW_SURPLUS", "NEW_OPEN_BOX", "REFURBISHED", "USED_TESTED", "USED", "FOR_PARTS"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CONDITION_LABELS: Record<Condition, string> = {
  NEW: "New",
  NEW_SURPLUS: "New surplus",
  NEW_OPEN_BOX: "New, open box",
  REFURBISHED: "Refurbished",
  USED_TESTED: "Used, tested",
  USED: "Used",
  FOR_PARTS: "For parts",
};

export function conditionLabel(c: string): string {
  return CONDITION_LABELS[c as Condition] ?? c;
}

/** "In stock" or "Ships in N days". */
export function leadTimeLabel(days: number): string {
  if (days <= 0) return "Ships from stock";
  if (days === 1) return "Ships in 1 day";
  if (days % 7 === 0 && days >= 14) return `Ships in ${days / 7} weeks`;
  return `Ships in ${days} days`;
}

/** GTIN-8/12/13/14 with a valid check digit, or empty. */
export function validGtin(raw: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(raw)) return false;
  const digits = raw.split("").map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((a, d, i) => a + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** The part fields as written to a product, keys computed here. */
export function partFields(input: { partNumber?: string; altPartNumbers?: string | string[] }) {
  const out: { partNumber?: string; partKey?: string; altPartNumbers?: string; altPartKeys?: string } = {};
  if (input.partNumber !== undefined) {
    out.partNumber = input.partNumber.trim().replace(/\s+/g, " ").slice(0, 80);
    out.partKey = normalisePart(out.partNumber);
  }
  if (input.altPartNumbers !== undefined) {
    const list = partList(input.altPartNumbers);
    out.altPartNumbers = list.join("; ");
    out.altPartKeys = keyList(list);
  }
  return out;
}


/** Part fields accepted from a product form or API call. Keys are never accepted. */
export const partInput = z.object({
  partNumber: z.string().max(80),
  altPartNumbers: z.union([z.string().max(1_000), z.array(z.string().max(80)).max(20)]),
  condition: z.enum(CONDITIONS),
  leadTimeDays: z.number().int().min(0).max(365),
  warrantyMonths: z.number().int().min(0).max(120),
  datasheetUrl: z.union([z.literal(""), z.string().url().max(500).refine((u) => /^https?:\/\//i.test(u), "Use an http(s) link")]),
  gtin: z.union([z.literal(""), z.string().refine(validGtin, "Not a valid GTIN (8, 12, 13 or 14 digits with check digit)")]),
  weightGrams: z.number().int().min(1).max(10_000_000).nullable(),
  countryOfOrigin: z.union([z.literal(""), z.string().regex(/^[A-Za-z]{2}$/, "Use a two-letter country code").transform((c) => c.toUpperCase())]),
});

/** Turn validated input into columns, computing the keys. */
export function partColumns(d: Partial<z.infer<typeof partInput>>) {
  const { partNumber, altPartNumbers, ...rest } = d;
  return { ...rest, ...partFields({ partNumber, altPartNumbers }) };
}

/** Drop undefined values so a partial update leaves those columns alone. */
export function stripUndefined<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
