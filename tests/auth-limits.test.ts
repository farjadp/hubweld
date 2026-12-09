import { describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { verifyCredentials } from "@/lib/credentials";
import { LIMITS } from "@/lib/rate-limit";
import { PASSWORD_MIN } from "@/lib/password-policy";
import { makeUser } from "./factory";

// The register route checks for an admin session; tests call it anonymously.
vi.mock("next-auth", async (orig) => ({ ...(await orig<typeof import("next-auth")>()), getServerSession: async () => null }));
const { POST: register } = await import("@/app/api/auth/register/route");

const PW = "correct horse battery";
const ip = () => `198.51.100.${Math.floor(Math.random() * 250)}-${Math.random()}`;

async function userWithPassword() {
  const u = await makeUser("CUSTOMER");
  return prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(PW, 4) } });
}

describe("verifyCredentials", () => {
  it("signs in with the right password, case-insensitively on a lowercase account", async () => {
    const u = await userWithPassword();
    const r = await verifyCredentials(`  ${u.email.toUpperCase()} `, PW, ip());
    expect(r).toMatchObject({ status: "ok", user: { id: u.id } });
  });

  it("gives unknown emails, wrong passwords and banned accounts the same answer", async () => {
    const u = await userWithPassword();
    const banned = await prisma.user.update({ where: { id: (await userWithPassword()).id }, data: { banned: true } });
    expect(await verifyCredentials("nobody@test.local", PW, ip())).toEqual({ status: "invalid" });
    expect(await verifyCredentials(u.email, "wrong password", ip())).toEqual({ status: "invalid" });
    expect(await verifyCredentials(banned.email, PW, ip())).toEqual({ status: "invalid" });
  });

  it("locks an email after LIMITS.login failures, from any address", async () => {
    const u = await userWithPassword();
    for (let i = 0; i < LIMITS.login.limit; i++) {
      expect((await verifyCredentials(u.email, "wrong password", ip())).status).toBe("invalid");
    }
    const r = await verifyCredentials(u.email, PW, ip());
    expect(r.status).toBe("limited");
  });

  it("limits one address across many emails (LIMITS.loginIp), counting every attempt", async () => {
    const addr = ip();
    for (let i = 0; i < LIMITS.loginIp.limit; i++) {
      expect((await verifyCredentials(`spray-${i}@test.local`, "guess", addr)).status).toBe("invalid");
    }
    expect((await verifyCredentials("spray-last@test.local", "guess", addr)).status).toBe("limited");
  });
});

describe("POST /api/auth/register password policy", () => {
  const body = (password: string) => ({
    email: `New-${Math.random().toString(36).slice(2)}@Test.local`,
    password,
    name: "New User",
    role: "CUSTOMER",
    acceptTerms: true,
  });
  const post = (b: unknown) =>
    register(new Request("http://test/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip() },
      body: JSON.stringify(b),
    }));

  it(`rejects passwords shorter than ${PASSWORD_MIN} with a readable message`, async () => {
    const res = await post(body("x".repeat(PASSWORD_MIN - 1)));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(String(PASSWORD_MIN));
  });

  it("accepts a long enough password and stores the email lowercased", async () => {
    const b = body("x".repeat(PASSWORD_MIN));
    const res = await post(b);
    expect(res.status).toBe(200);
    const { id } = await res.json();
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).email).toBe(b.email.toLowerCase());
  });
});
