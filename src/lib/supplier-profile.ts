import { z } from "zod";

/** The rich supplier profile (the compare doc's "company profile and directory" row). */
export const COMPANY_TYPES = ["MANUFACTURER", "DISTRIBUTOR", "DEALER", "BROKER", "REPAIR"] as const;
export const COMPANY_TYPE_LABEL: Record<(typeof COMPANY_TYPES)[number], string> = {
  MANUFACTURER: "Manufacturer",
  DISTRIBUTOR: "Distributor",
  DEALER: "Authorized dealer",
  BROKER: "Broker / surplus",
  REPAIR: "Repair and refurbishment",
};
export const EMPLOYEE_BUCKETS = ["1-10", "11-50", "51-200", "201-1000", "1000+"] as const;

const list = (max: number, each = 60) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : v.split(",")).map((s) => s.trim()).filter(Boolean))
    .refine((v) => v.length <= max, `Up to ${max} entries`)
    .refine((v) => v.every((s) => s.length <= each), `Each entry is at most ${each} characters`)
    // Case-insensitive de-duplication, first spelling wins.
    .transform((v) => v.filter((s, i) => v.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i));

/** An https link on the given host (or blank). */
const link = (hosts: string[]) =>
  z
    .string()
    .trim()
    .max(300)
    .refine((v) => {
      if (!v) return true;
      try {
        const u = new URL(v);
        return u.protocol === "https:" && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
      } catch {
        return false;
      }
    }, `Use an https link on ${hosts[0]}`);

export const supplierProfileInput = z.object({
  companyType: z.enum([...COMPANY_TYPES, ""]).optional(),
  brands: list(30).optional(),
  markets: list(30).optional(),
  certifications: list(20).optional(),
  yearFounded: z.number().int().min(1800).max(new Date().getFullYear()).nullable().optional(),
  employees: z.enum([...EMPLOYEE_BUCKETS, ""]).optional(),
  linkedinUrl: link(["linkedin.com"]).optional(),
  youtubeUrl: link(["youtube.com", "youtu.be"]).optional(),
});
export type SupplierProfileInput = z.infer<typeof supplierProfileInput>;

/** Prisma data for an update: lists are stored comma-separated. */
export function profileData(d: SupplierProfileInput) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d)) {
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(", ") : v;
  }
  return out;
}

export const splitList = (csv: string) => csv.split(",").map((s) => s.trim()).filter(Boolean);
