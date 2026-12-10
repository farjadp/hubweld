import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
const { PUT } = await import("@/app/api/me/locale/route");

const put = (body: unknown) => PUT(new Request("http://x/api/me/locale", { method: "PUT", body: JSON.stringify(body) }));

describe("PUT /api/me/locale", () => {
  it("saves the signed-in user's language", async () => {
    const u = await makeUser("CUSTOMER");
    caller = { id: u.id, role: u.role, email: u.email, name: u.name };
    expect((await put({ locale: "fa" })).status).toBe(200);
    expect((await prisma.user.findUnique({ where: { id: u.id } }))?.locale).toBe("fa");
  });

  it("rejects unknown languages and signed-out callers", async () => {
    const u = await makeUser("CUSTOMER");
    caller = { id: u.id, role: u.role, email: u.email, name: u.name };
    expect((await put({ locale: "ar" })).status).toBe(400);
    expect((await prisma.user.findUnique({ where: { id: u.id } }))?.locale).toBe("en");
    caller = null;
    expect((await put({ locale: "fa" })).status).toBe(401);
  });
});
