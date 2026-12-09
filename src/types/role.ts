/**
 * User roles. Mirrors the values stored in prisma `User.role` (a String column):
 * CUSTOMER | WELDER | SUPPLIER | ADMIN.
 */
export const ROLES = ["CUSTOMER", "WELDER", "SUPPLIER", "ADMIN"] as const;

export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
