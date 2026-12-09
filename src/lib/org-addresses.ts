import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasScope, isManager, type ActingOrg } from "@/lib/org";
import { TeamError } from "@/lib/org-team";

type Db = PrismaClient | Prisma.TransactionClient;

/** A company may keep this many shipping addresses. */
export const MAX_ADDRESSES = 30;

export const addressInput = z.object({
  label: z.string().trim().max(60).default(""),
  name: z.string().trim().min(1, "Contact name is required").max(120),
  company: z.string().trim().max(120).default(""),
  address: z.string().trim().min(1, "Street address is required").max(300),
  city: z.string().trim().min(1, "City is required").max(120),
  region: z.string().trim().max(60).default(""),
  postal: z.string().trim().max(20).default(""),
  country: z.string().trim().length(2, "Use a two-letter country code").transform((c) => c.toUpperCase()).default("CA"),
  phone: z.string().trim().max(40).default(""),
  isDefault: z.boolean().default(false),
  isBilling: z.boolean().default(false),
});
export type AddressInput = z.infer<typeof addressInput>;
export const addressPatch = addressInput.partial();

export type Ship = { name: string; company: string; address: string; city: string; region: string; postal: string; country: string; phone: string };

/** Who may edit the address book: owners, admins, and members who buy. */
export function mayEditAddresses(org: ActingOrg): boolean {
  return isManager(org) || hasScope(org, "BUY");
}

export async function listAddresses(orgId: string) {
  return prisma.orgAddress.findMany({ where: { organizationId: orgId }, orderBy: [{ isDefault: "desc" }, { label: "asc" }, { createdAt: "asc" }] });
}

/**
 * Save an address. The first address becomes the default; setting a new
 * default (or billing address) clears the old one in the same transaction.
 */
export async function saveAddress(org: ActingOrg, input: Partial<AddressInput>, id?: string) {
  if (!mayEditAddresses(org)) throw new TeamError(403, "Only owners, admins and members who buy can edit addresses.");
  return prisma.$transaction(async (tx) => {
    if (id) {
      const found = await tx.orgAddress.findFirst({ where: { id, organizationId: org.orgId }, select: { id: true } });
      if (!found) throw new TeamError(404, "Address not found");
    } else if ((await tx.orgAddress.count({ where: { organizationId: org.orgId } })) >= MAX_ADDRESSES) {
      throw new TeamError(400, `A company can keep up to ${MAX_ADDRESSES} addresses.`);
    }
    const first = !id && (await tx.orgAddress.count({ where: { organizationId: org.orgId } })) === 0;
    const data = { ...input, ...(first ? { isDefault: true } : {}) };
    if (data.isDefault) await tx.orgAddress.updateMany({ where: { organizationId: org.orgId, isDefault: true, NOT: id ? { id } : undefined }, data: { isDefault: false } });
    if (data.isBilling) await tx.orgAddress.updateMany({ where: { organizationId: org.orgId, isBilling: true, NOT: id ? { id } : undefined }, data: { isBilling: false } });
    return id
      ? tx.orgAddress.update({ where: { id }, data })
      : tx.orgAddress.create({ data: { ...(data as AddressInput), organizationId: org.orgId } });
  });
}

/** Delete an address; if it was the default, the oldest remaining one takes over. */
export async function deleteAddress(org: ActingOrg, id: string) {
  if (!mayEditAddresses(org)) throw new TeamError(403, "Only owners, admins and members who buy can edit addresses.");
  await prisma.$transaction(async (tx) => {
    const a = await tx.orgAddress.findFirst({ where: { id, organizationId: org.orgId } });
    if (!a) throw new TeamError(404, "Address not found");
    await tx.orgAddress.delete({ where: { id } });
    if (a.isDefault) {
      const next = await tx.orgAddress.findFirst({ where: { organizationId: org.orgId }, orderBy: { createdAt: "asc" } });
      if (next) await tx.orgAddress.update({ where: { id: next.id }, data: { isDefault: true } });
    }
  });
}

/**
 * Where a new order ships unless the buyer changes it: the company's default
 * address, else the last order's address, else the fallback.
 */
export async function defaultShipFor(db: Db, orgId: string | null, fallback: Partial<Ship> = {}): Promise<Ship> {
  const blank: Ship = { name: "", company: "", address: "", city: "", region: "", postal: "", country: "CA", phone: "", ...fallback };
  if (!orgId) return blank;
  const a = await db.orgAddress.findFirst({ where: { organizationId: orgId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  if (a) return { name: a.name, company: a.company, address: a.address, city: a.city, region: a.region, postal: a.postal, country: a.country, phone: a.phone };
  const o = await db.order.findFirst({ where: { buyerOrgId: orgId }, orderBy: { createdAt: "desc" } });
  if (!o) return blank;
  return { name: o.shipName, company: o.shipCompany, address: o.shipAddress, city: o.shipCity, region: o.shipRegion, postal: o.shipPostal, country: o.shipCountry, phone: o.shipPhone };
}

/** The buyer company's billing identity, copied onto an invoice when it is issued. */
export async function billingIdentity(db: Db, orgId: string | null, fallbackName: string) {
  if (!orgId) return { billName: fallbackName, billTaxNumber: "", billCountry: "", billAddress: "" };
  const org = await db.organization.findUnique({
    where: { id: orgId },
    select: { name: true, legalName: true, taxNumber: true, country: true, addresses: { where: { isBilling: true }, take: 1 } },
  });
  const a = org?.addresses[0];
  return {
    billName: org?.legalName || org?.name || fallbackName,
    billTaxNumber: org?.taxNumber ?? "",
    billCountry: a?.country || org?.country || "",
    billAddress: a ? [a.address, [a.city, a.region, a.postal].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ") : "",
  };
}
