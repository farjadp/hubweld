import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { keyList, normalisePart, partList, validGtin, leadTimeLabel } from "@/lib/parts";
import { searchProductIds } from "@/lib/search";
import { makeProduct, makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
vi.mock("next/headers", () => ({ headers: () => new Headers() }));

const { POST: createProduct } = await import("@/app/api/products/route");
const { PATCH: patchProduct, GET: getProduct } = await import("@/app/api/products/[id]/route");

const json = (method: string, body?: unknown) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

async function supplier() {
  const u = await makeUser("SUPPLIER");
  await prisma.supplierProfile.create({ data: { userId: u.id, businessName: `${u.name} Supply`, approved: true } });
  return u;
}

describe("part numbers", () => {
  it("normalises every way a part number is printed to one key", () => {
    for (const v of ["4,075,177", "4 075 177", "4075177", " 4.075.177 ", "4-075-177"]) expect(normalisePart(v)).toBe("4075177");
    expect(normalisePart("fr-42,0001 x")).toBe("FR420001X");
  });

  it("splits alternatives on ; , and new lines but keeps thousands separators", () => {
    expect(partList("4,075,177; FR-12\nAB 9, CD-1")).toEqual(["4,075,177", "FR-12", "AB 9", "CD-1"]);
    expect(partList(["x-1", "X1", " "])).toEqual(["x-1"]);
    expect(keyList(["4,075,177", "FR-12"])).toBe(",4075177,FR12,");
    expect(keyList([])).toBe("");
  });

  it("checks GTIN check digits", () => {
    expect(validGtin("4006381333931")).toBe(true);
    expect(validGtin("4006381333932")).toBe(false);
    expect(validGtin("12345")).toBe(false);
  });

  it("labels lead times", () => {
    expect(leadTimeLabel(0)).toBe("Ships from stock");
    expect(leadTimeLabel(21)).toBe("Ships in 3 weeks");
    expect(leadTimeLabel(5)).toBe("Ships in 5 days");
  });
});

describe("product API with part fields", () => {
  it("stores part fields, computes keys on the server and ignores a key sent by the client", async () => {
    const s = await supplier();
    caller = { id: s.id, role: "SUPPLIER", email: s.email, name: s.name };
    const cat = await prisma.productCategory.upsert({ where: { slug: "test" }, create: { slug: "test", name: "Test" }, update: {} });
    const res = await createProduct(json("POST", {
      name: "Fronius torch liner", slug: `liner-${s.id}`, categoryId: cat.id, priceCents: 5_000, stock: 3,
      partNumber: "4,075,177", altPartNumbers: "42,0001,1234; FR 4075", condition: "USED_TESTED",
      leadTimeDays: 14, warrantyMonths: 6, gtin: "4006381333931", countryOfOrigin: "at", weightGrams: 450,
      partKey: "HACKED", altPartKeys: ",HACKED,",
    }));
    expect(res.status).toBe(200);
    const { id } = await res.json();
    const p = await prisma.product.findUniqueOrThrow({ where: { id } });
    expect(p.partKey).toBe("4075177");
    expect(p.altPartNumbers).toBe("42,0001,1234; FR 4075");
    expect(p.altPartKeys).toBe(",4200011234,FR4075,");
    expect(p.countryOfOrigin).toBe("AT");
    expect(p.condition).toBe("USED_TESTED");

    const detail = await (await getProduct(json("GET"), { params: Promise.resolve({ id }) })).json();
    expect(detail.partNumber).toBe("4,075,177");
    expect(detail.altPartNumbers).toEqual(["42,0001,1234", "FR 4075"]);
    expect(detail.leadTimeDays).toBe(14);

    // A patch that does not mention part fields leaves them alone.
    expect((await patchProduct(json("PATCH", { stock: 9 }), { params: Promise.resolve({ id }) })).status).toBe(200);
    expect((await prisma.product.findUniqueOrThrow({ where: { id } })).partKey).toBe("4075177");
    // Changing the part number recomputes the key.
    await patchProduct(json("PATCH", { partNumber: "ab-12" }), { params: Promise.resolve({ id }) });
    expect((await prisma.product.findUniqueOrThrow({ where: { id } })).partKey).toBe("AB12");
  });

  it("rejects a bad GTIN, condition or country", async () => {
    const s = await supplier();
    caller = { id: s.id, role: "SUPPLIER", email: s.email, name: s.name };
    const p = await makeProduct(s.id);
    for (const bad of [{ gtin: "4006381333932" }, { condition: "MINT" }, { countryOfOrigin: "Austria" }, { datasheetUrl: "javascript:alert(1)" }]) {
      expect((await patchProduct(json("PATCH", bad), { params: Promise.resolve({ id: p.id }) })).status).toBe(400);
    }
  });
});

describe("search by part number", () => {
  it("finds a part however it is typed, by alternative too, and ranks part hits first", async () => {
    const s = await supplier();
    const tag = s.id.slice(-6);
    const byPart = await makeProduct(s.id);
    await prisma.product.update({ where: { id: byPart.id }, data: { partNumber: `9${tag},177`, partKey: normalisePart(`9${tag}177`) } });
    const byAlt = await makeProduct(s.id);
    await prisma.product.update({ where: { id: byAlt.id }, data: { altPartNumbers: `x; 9${tag},177`, altPartKeys: keyList(["x", `9${tag}177`]) } });
    // Newer and featured, so it would come first if text hits were not ranked below part hits.
    const byName = await makeProduct(s.id);
    await prisma.product.update({ where: { id: byName.id }, data: { name: `Kit for 9${tag}177 torches`, featured: true } });

    const where = { status: "ACTIVE" };
    const orderBy = [{ featured: "desc" as const }, { createdAt: "desc" as const }];
    for (const q of [`9${tag}177`, `9${tag},177`, `9 ${tag} 177`]) {
      const found = await searchProductIds({ where, q, orderBy, pageSize: 24, pageOf: () => 1 });
      expect(found.ids.slice(0, 2).sort()).toEqual([byPart.id, byAlt.id].sort());
    }
    const exact = await searchProductIds({ where, q: `9${tag}177`, orderBy, pageSize: 24, pageOf: () => 1 });
    expect(exact.ids).toContain(byName.id);
    expect(exact.ids.indexOf(byName.id)).toBeGreaterThan(1);
    expect(exact.total).toBe(3);

    // Prefix: the start of a part number finds it; the middle of an alternative does not.
    const prefix = await searchProductIds({ where, q: `9${tag}`, orderBy, pageSize: 24, pageOf: () => 1 });
    expect(prefix.ids).toEqual(expect.arrayContaining([byPart.id, byAlt.id]));
    const middle = await searchProductIds({ where, q: `${tag}177`, orderBy, pageSize: 24, pageOf: () => 1 });
    expect(middle.ids).not.toContain(byAlt.id);
  });

  it("pages across the part hits and the text hits without repeating", async () => {
    const s = await supplier();
    const tag = `Z${s.id.slice(-6).toUpperCase()}`;
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const p = await makeProduct(s.id);
      await prisma.product.update({ where: { id: p.id }, data: { partNumber: `${tag}${i}`, partKey: `${tag}${i}` } });
      ids.push(p.id);
    }
    for (let i = 0; i < 3; i++) {
      const p = await makeProduct(s.id);
      await prisma.product.update({ where: { id: p.id }, data: { description: `fits ${tag}` } });
      ids.push(p.id);
    }
    const args = { where: { status: "ACTIVE" }, q: tag, orderBy: [{ createdAt: "desc" as const }], pageSize: 2 };
    const seen: string[] = [];
    for (let page = 1; page <= 3; page++) seen.push(...(await searchProductIds({ ...args, pageOf: () => page })).ids);
    expect(seen).toHaveLength(6);
    expect(new Set(seen)).toEqual(new Set(ids));
    expect(ids.slice(0, 3)).toEqual(expect.arrayContaining(seen.slice(0, 3)));
  });
});
