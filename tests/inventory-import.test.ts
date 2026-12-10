import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { autoMap, parseCondition, parsePrice } from "@/lib/inventory-import";
import { makeProduct, makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
vi.mock("next/headers", () => ({ headers: () => new Headers() }));
process.env.IMPORT_DIR = `${process.cwd()}/.data/test-imports`;

const { POST: upload, GET: history } = await import("@/app/api/supplier/imports/route");
const { GET: getBatch, PATCH: patchBatch } = await import("@/app/api/supplier/imports/[id]/route");
const { POST: apply } = await import("@/app/api/supplier/imports/[id]/apply/route");
const { GET: errorsCsv } = await import("@/app/api/supplier/imports/[id]/errors.csv/route");
const { GET: template } = await import("@/app/api/supplier/imports/template.xlsx/route");

type U = Awaited<ReturnType<typeof makeUser>>;
const as = (u: U | null) => { caller = u && { id: u.id, role: u.role, email: u.email, name: u.name }; };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (method: string, body?: unknown) =>
  new Request("http://test/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

function file(content: string | Buffer, name = "stock.csv") {
  const fd = new FormData();
  fd.append("file", new File([new Uint8Array(typeof content === "string" ? Buffer.from(content) : content)], name));
  return new Request("http://test/api/supplier/imports", { method: "POST", body: fd });
}

async function supplier(approved = true) {
  const u = await makeUser("SUPPLIER");
  await prisma.supplierProfile.create({ data: { userId: u.id, businessName: `${u.name} Supply`, approved } });
  return u;
}

const HEADER = "Part No,Description,Manufacturer,Unit Price,Qty,Category,Condition,SKU";
const csv = (...rows: string[]) => [HEADER, ...rows].join("\n");

beforeAll(async () => {
  const parent = await prisma.productCategory.upsert({ where: { slug: "imp-torches" }, create: { slug: "imp-torches", name: "Import Torches" }, update: {} });
  await prisma.productCategory.upsert({ where: { slug: "imp-torch-parts" }, create: { slug: "imp-torch-parts", name: "Torch Parts", parentId: parent.id }, update: {} });
  await prisma.productCategory.upsert({ where: { slug: "imp-gloves" }, create: { slug: "imp-gloves", name: "Welding Gloves", parentId: parent.id }, update: {} });
});

describe("import parsing helpers", () => {
  it("maps headers by name and alias, remembering a previous mapping", () => {
    expect(autoMap(["Part No", "Description", "Manufacturer", "Unit Price", "Qty", "Category"])).toEqual({
      partNumber: "Part No", description: "Description", brand: "Manufacturer", price: "Unit Price", stock: "Qty", category: "Category",
    });
    expect(autoMap(["Artikel", "Bezeichnung"], { partNumber: "Artikel", name: "Bezeichnung" })).toEqual({ partNumber: "Artikel", name: "Bezeichnung" });
  });

  it("reads prices and conditions the way suppliers write them", () => {
    expect(parsePrice("$1,234.50")).toBe(123_450);
    expect(parsePrice("49,50")).toBe(4_950);
    expect(parsePrice("CAD 12")).toBe(1_200);
    expect(parsePrice("12 dollars")).toBeNull();
    expect(parseCondition("used, tested")).toBe("USED_TESTED");
    expect(parseCondition("Open box")).toBe("NEW_OPEN_BOX");
    expect(parseCondition("mint")).toBeNull();
  });
});

describe("inventory import", () => {
  it("previews without writing, then applies exactly the previewed counts; a second upload changes nothing", async () => {
    const s = await supplier();
    as(s);
    const content = csv(
      `"4,075,177",Torch liner 4.5 m,Fronius,49.50,12,imp-torch-parts,"used, tested",`,
      `42-0001-1234,Contact tip M6,Fronius,$3.00,200,Import Torches > Torch Parts,,`,
      `X-1,Gloves,Lincoln,12,5,Gloves for welding,NEW,`,
      `X-2,Bad price,Lincoln,twelve,5,imp-gloves,NEW,`,
    );
    const res = await upload(file(content));
    expect(res.status).toBe(200);
    const preview = await res.json();
    expect(preview.counts).toMatchObject({ total: 4, create: 2, error: 2 });
    expect(preview.rows.find((r: { row: number }) => r.row === 4).errors[0]).toMatchObject({ row: 4, column: "Category" });
    expect(preview.rows.find((r: { row: number }) => r.row === 4).errors[0].message).toMatch(/Did you mean imp-gloves/);
    expect(preview.rows.find((r: { row: number }) => r.row === 5).errors[0]).toMatchObject({ row: 5, column: "Unit Price" });
    const org = await prisma.organization.findUniqueOrThrow({ where: { personalUserId: s.id } });
    expect(await prisma.product.count({ where: { organizationId: org.id } })).toBe(0);

    const applied = await apply(json("POST", {}), ctx(preview.batch.id));
    expect(applied.status).toBe(200);
    const result = await applied.json();
    expect(result.batch).toMatchObject({ status: "APPLIED", createdCount: 2, updatedCount: 0, failedCount: 2 });
    const products = await prisma.product.findMany({ where: { organizationId: org.id }, orderBy: { partKey: "asc" } });
    expect(products.map((p) => [p.partKey, p.condition, p.status, p.priceCents])).toEqual([
      ["4075177", "USED_TESTED", "ACTIVE", 4_950],
      ["4200011234", "NEW", "ACTIVE", 300],
    ]);
    expect(products.every((p) => p.importBatchId === preview.batch.id && p.supplierId === s.id)).toBe(true);

    // The error report keeps row and column.
    const report = await (await errorsCsv(json("GET"), ctx(preview.batch.id))).text();
    expect(report).toMatch(/^row,column,message\r\n4,Category,/);

    // The same file again: every good row is unchanged.
    const again = await (await upload(file(content))).json();
    expect(again.counts).toMatchObject({ create: 0, update: 0, unchanged: 2, error: 2 });
  });

  it("updates by SKU, else by part number and condition, and remembers the mapping", async () => {
    const s = await supplier();
    as(s);
    const first = await (await upload(file(csv(`A-1,Liner,Fronius,10,1,imp-torch-parts,NEW,SKU-1`, `B-2,Tip,Fronius,2,1,imp-torch-parts,USED,`)))).json();
    await apply(json("POST", {}), ctx(first.batch.id));
    const second = await (await upload(file(csv(
      `A-1-NEW,Liner,Fronius,11,1,imp-torch-parts,NEW,SKU-1`, // same SKU: update (part number and price change)
      `B-2,Tip,Fronius,2,7,imp-torch-parts,USED,`, // same part + condition: stock update
      `B-2,Tip,Fronius,2,7,imp-torch-parts,NEW,`, // same part, other condition: new product
    )))).json();
    expect(second.rows.map((r: { action: string }) => r.action)).toEqual(["update", "update", "create"]);
    expect(second.rows[0].changed).toEqual(expect.arrayContaining(["partNumber", "priceCents"]));
    await apply(json("POST", {}), ctx(second.batch.id));
    const org = await prisma.organization.findUniqueOrThrow({ where: { personalUserId: s.id } });
    const bySku = await prisma.product.findFirstOrThrow({ where: { organizationId: org.id, sku: "SKU-1" } });
    expect([bySku.partKey, bySku.priceCents]).toEqual(["A1NEW", 1_100]);
    expect(await prisma.product.count({ where: { organizationId: org.id } })).toBe(3);

    // A file with other headers: fix the mapping, then it is remembered.
    const odd = await (await upload(file("Artikel,Bezeichnung,Marke,Preis,Menge,Kategorie\nZ-9,Glove,Ansell,5,1,imp-gloves\n"))).json();
    expect(odd.mappingProblems.length).toBeGreaterThan(0);
    const fixed = await (await patchBatch(json("PATCH", { mapping: { partNumber: "Artikel", name: "Bezeichnung", brand: "Marke", price: "Preis", stock: "Menge", category: "Kategorie" } }), ctx(odd.batch.id))).json();
    expect(fixed.counts).toMatchObject({ create: 1, error: 0 });
    const next = await (await upload(file("Artikel,Bezeichnung,Marke,Preis,Menge,Kategorie\nZ-8,Glove,Ansell,5,1,imp-gloves\n"))).json();
    expect(next.mappingProblems).toEqual([]);
    expect(next.mapping.partNumber).toBe("Artikel");
  });

  it("sets missing stock to 0 only with confirmation, and never for another organization", async () => {
    const [s, other] = await Promise.all([supplier(), supplier()]);
    as(s);
    const mine = await makeProduct(s.id, { stock: 5 });
    const theirs = await makeProduct(other.id, { stock: 5 });
    const b = await (await upload(file(csv(`K-1,Kept,Fronius,1,3,imp-torch-parts,NEW,`)))).json();
    expect((await apply(json("POST", { zeroMissing: true }), ctx(b.batch.id))).status).toBe(400);
    const res = await (await apply(json("POST", { zeroMissing: true, confirmZeroMissing: true }), ctx(b.batch.id))).json();
    expect(res.batch.zeroedCount).toBe(1);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: mine.id } })).stock).toBe(0);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: theirs.id } })).stock).toBe(5);
    const kept = await prisma.product.findFirstOrThrow({ where: { partKey: "K1", supplierId: s.id } });
    expect(kept.stock).toBe(3);
  });

  it("applies once, keeps batches to their organization, and saves drafts for an unapproved supplier", async () => {
    const [s, outsider, pending] = await Promise.all([supplier(), supplier(), supplier(false)]);
    as(s);
    const b = await (await upload(file(csv(`D-1,Liner,Fronius,1,3,imp-torch-parts,NEW,`)))).json();
    const [r1, r2] = await Promise.all([apply(json("POST", {}), ctx(b.batch.id)), apply(json("POST", {}), ctx(b.batch.id))]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(await prisma.product.count({ where: { partKey: "D1", supplierId: s.id } })).toBe(1);

    as(outsider);
    expect((await getBatch(json("GET"), ctx(b.batch.id))).status).toBe(404);
    expect((await apply(json("POST", {}), ctx(b.batch.id))).status).toBe(404);
    expect(await (await history()).json()).toEqual([]);

    as(await makeUser("CUSTOMER"));
    expect((await upload(file(csv(`D-1,Liner,Fronius,1,3,imp-torch-parts,NEW,`)))).status).toBe(403);

    as(pending);
    const p = await (await upload(file(csv(`P-1,Liner,Fronius,1,3,imp-torch-parts,NEW,`)))).json();
    const done = await (await apply(json("POST", {}), ctx(p.batch.id))).json();
    expect(done.drafts).toBe(true);
    expect((await prisma.product.findFirstOrThrow({ where: { partKey: "P1", supplierId: pending.id } })).status).toBe("DRAFT");
  });

  it("refuses files that are not spreadsheets and serves a template it can read back", async () => {
    const s = await supplier();
    as(s);
    expect((await upload(file(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]), "x.csv"))).status).toBe(415);
    expect((await upload(file("Part No\n"))).status).toBe(400);
    const t = await template();
    expect(t.headers.get("content-type")).toMatch(/spreadsheetml/);
    const fromTemplate = await (await upload(file(Buffer.from(await t.arrayBuffer()), "template.xlsx"))).json();
    expect(fromTemplate.mappingProblems).toEqual([]);
    expect(fromTemplate.counts.total).toBe(1);
  });

  it("keeps going when one chunk fails, and then does not zero missing stock", async () => {
    const s = await supplier();
    as(s);
    const rows = Array.from({ length: 250 }, (_, i) => `CH-${i},Part ${i},Fronius,1,1,imp-torch-parts,NEW,`);
    const b = await (await upload(file(csv(...rows)))).json();
    const spy = vi.spyOn(prisma, "$transaction").mockImplementationOnce(async () => { throw new Error("disk full"); });
    const res = await (await apply(json("POST", { zeroMissing: true, confirmZeroMissing: true }), ctx(b.batch.id))).json();
    spy.mockRestore();
    expect(res.batch).toMatchObject({ createdCount: 50, failedCount: 200, zeroedCount: 0 });
    expect(res.errors[0].message).toMatch(/rows 2–201 failed together/);
  });

  it("previews 2,000 rows in under 10 seconds", async () => {
    const s = await supplier();
    as(s);
    const rows = Array.from({ length: 2_000 }, (_, i) => `PF-${i},Part number ${i},Fronius,${i}.99,${i},imp-torch-parts,NEW,SKU-PF-${i}`);
    const t0 = Date.now();
    const res = await upload(file(csv(...rows)));
    const ms = Date.now() - t0;
    expect(res.status).toBe(200);
    expect((await res.json()).counts.create).toBe(2_000);
    expect(ms).toBeLessThan(10_000);
  }, 30_000);
});
