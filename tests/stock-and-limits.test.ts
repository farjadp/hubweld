import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { takeStock, StockError } from "@/lib/orders";
import { checkLimit, consume, recordHit, clientIp } from "@/lib/rate-limit";
import { makeProduct, makeUser } from "./factory";

describe("takeStock", () => {
  it("takes the last unit once and refuses the second buyer", async () => {
    const s = await makeUser("SUPPLIER");
    const p = await makeProduct(s.id, { stock: 1 });
    const line = [{ productId: p.id, quantity: 1, name: p.name }];

    await prisma.$transaction((tx) => takeStock(tx, line, { requireActive: true }));
    await expect(prisma.$transaction((tx) => takeStock(tx, line, { requireActive: true }))).rejects.toBeInstanceOf(StockError);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(0);
  });

  it("rolls back every line when one cannot be covered", async () => {
    const s = await makeUser("SUPPLIER");
    const [a, b] = [await makeProduct(s.id, { stock: 5 }), await makeProduct(s.id, { stock: 1 })];
    await expect(
      prisma.$transaction((tx) =>
        takeStock(tx, [
          { productId: a.id, quantity: 2, name: a.name },
          { productId: b.id, quantity: 3, name: b.name },
        ])
      )
    ).rejects.toThrow(`Not enough stock for ${b.name}`);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: a.id } })).stock).toBe(5);
  });

  it("will not sell a product that left sale, but restocks it for a supplier", async () => {
    const s = await makeUser("SUPPLIER");
    const p = await makeProduct(s.id, { stock: 4, status: "ARCHIVED" });
    const line = [{ productId: p.id, quantity: 1, name: p.name }];
    await expect(prisma.$transaction((tx) => takeStock(tx, line, { requireActive: true }))).rejects.toBeInstanceOf(StockError);
    await prisma.$transaction((tx) => takeStock(tx, line));
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(3);
  });

  it("skips lines that are not catalogue products", async () => {
    await prisma.$transaction((tx) => takeStock(tx, [{ productId: null, quantity: 99, name: "Lot" }]));
  });
});

describe("rate limit", () => {
  const l = { limit: 3, windowMs: 60_000 };

  it("allows up to the limit, then blocks until the window ends", async () => {
    const key = `t:${Math.random()}`;
    const t0 = new Date("2026-11-19T10:00:00Z");
    for (let i = 0; i < 3; i++) expect((await consume(key, l, t0)).ok).toBe(true);
    const blocked = await consume(key, l, new Date(t0.getTime() + 10_000));
    expect(blocked).toEqual({ ok: false, retryAfterSec: 50 });
    expect((await consume(key, l, new Date(t0.getTime() + 60_000))).ok).toBe(true);
  });

  it("checkLimit never counts; recordHit does", async () => {
    const key = `t:${Math.random()}`;
    for (let i = 0; i < 10; i++) expect((await checkLimit(key, l)).ok).toBe(true);
    for (let i = 0; i < 3; i++) await recordHit(key, l);
    expect((await checkLimit(key, l)).ok).toBe(false);
  });

  it("keys on the proxy-added address, not the one the client sent", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.9" } });
    expect(clientIp(req)).toBe("203.0.113.9");
  });
});
