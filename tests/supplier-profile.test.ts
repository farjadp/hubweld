import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { supplierProfileInput } from "@/lib/supplier-profile";
import { makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
const { PATCH: patchAccount } = await import("@/app/api/account/route");

const json = (body: unknown) => new Request("http://test/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("rich supplier profile", () => {
  it("cleans lists and accepts only https links on the right host", () => {
    const ok = supplierProfileInput.parse({ brands: " Lincoln, Miller,lincoln ,, ESAB", linkedinUrl: "https://www.linkedin.com/company/acme", youtubeUrl: "" });
    expect(ok.brands).toEqual(["Lincoln", "Miller", "ESAB"]);
    for (const bad of ["http://linkedin.com/x", "https://linkedin.com.evil.io/x", "javascript:alert(1)"]) {
      expect(supplierProfileInput.safeParse({ linkedinUrl: bad }).success).toBe(false);
    }
    expect(supplierProfileInput.safeParse({ yearFounded: 3000 }).success).toBe(false);
    expect(supplierProfileInput.safeParse({ brands: Array.from({ length: 31 }, (_, i) => `B${i}`) }).success).toBe(false);
  });

  it("saves the profile for a supplier and ignores it for a buyer", async () => {
    const s = await makeUser("SUPPLIER");
    caller = { id: s.id, role: s.role, email: s.email, name: s.name };
    const res = await patchAccount(json({ businessName: "Acme Weld Supply", profile: { companyType: "DISTRIBUTOR", brands: "Lincoln, Miller", certifications: ["ISO 9001"], yearFounded: 1998, employees: "11-50" } }));
    expect(res.status).toBe(200);
    expect(await prisma.supplierProfile.findUniqueOrThrow({ where: { userId: s.id } })).toMatchObject({
      businessName: "Acme Weld Supply", companyType: "DISTRIBUTOR", brands: "Lincoln, Miller", certifications: "ISO 9001", yearFounded: 1998, employees: "11-50",
    });
    expect((await patchAccount(json({ profile: { linkedinUrl: "https://example.com" } }))).status).toBe(400);

    const b = await makeUser();
    caller = { id: b.id, role: b.role, email: b.email, name: b.name };
    expect((await patchAccount(json({ profile: { brands: "X" } }))).status).toBe(200);
    expect(await prisma.supplierProfile.findUnique({ where: { userId: b.id } })).toBeNull();
  });
});
