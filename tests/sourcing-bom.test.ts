import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { ensurePersonalOrg } from "@/lib/org";
import { parseBomGrid, parseBomText } from "@/lib/bom";
import { makeProduct, makeUser } from "./factory";

let caller: { id: string; role: string; email: string; name: string } | null = null;
vi.mock("@/lib/current-user", () => ({ getCurrentUser: async () => caller }));
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendMailSafe: vi.fn(async () => {}),
}));

const { POST: parse } = await import("@/app/api/requests/bom/parse/route");
const { POST: submit } = await import("@/app/api/requests/bom/route");

type U = Awaited<ReturnType<typeof makeUser>>;
const as = (u: U) => { caller = { id: u.id, role: u.role, email: u.email, name: u.name }; };
const json = (body: unknown) => new Request("http://test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

let run = 0;
async function seller() {
  const u = await makeUser("SUPPLIER");
  const orgId = await ensurePersonalOrg(u.id);
  await prisma.organization.update({ where: { id: orgId }, data: { isSupplier: true, supplierApprovedAt: new Date() } });
  return { u, orgId };
}
async function listing(s: { u: U; orgId: string }, partNumber: string, opts: { stock?: number; alt?: string; priceCents?: number } = {}) {
  const p = await makeProduct(s.u.id, { organizationId: s.orgId, stock: opts.stock ?? 100, priceCents: opts.priceCents ?? 1_000 });
  const key = partNumber.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return prisma.product.update({
    where: { id: p.id },
    data: { partNumber, partKey: key, ...(opts.alt ? { altPartNumbers: opts.alt, altPartKeys: `,${opts.alt.toUpperCase().replace(/[^A-Z0-9]/g, "")},` } : {}) },
  });
}

beforeAll(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("BOM parsing", () => {
  it("reads tab, semicolon and comma pastes, keeps 4,075,177 whole and flags bad lines", () => {
    const tab = parseBomText("Part number\tQty\tBrand\tDescription\n4075177\t10\tLincoln\tContact tip\nKP2744-1\t5");
    expect(tab.skippedHeader).toBe(true);
    expect(tab.lines.map((l) => [l.partKey, l.quantity, l.brand, l.description])).toEqual([
      ["4075177", 10, "Lincoln", "Contact tip"],
      ["KP27441", 5, "", ""],
    ]);
    const comma = parseBomText("4,075,177, 10, Lincoln\nABC-1,5\n123,456");
    expect(comma.lines.map((l) => [l.partNumber, l.quantity])).toEqual([["4,075,177", 10], ["ABC-1", 5], ["123", 456]]);
    const semi = parseBomText("42,0001,1234;3;Fronius\n;2\nXYZ;lots");
    expect(semi.lines[0]).toMatchObject({ partNumber: "42,0001,1234", quantity: 3 });
    expect(semi.lines[1].error).toMatch(/part number or a description/);
    expect(semi.lines[2].error).toMatch(/not a whole quantity/);
  });

  it("finds columns in an uploaded sheet by header name, in any order", () => {
    const r = parseBomGrid([["Description", "QTY", "MPN"], ["Nozzle", "4", "169-728"], ["", "", ""], ["Tip", "x", "123"]]);
    expect(r.lines.map((l) => [l.row, l.partKey, l.quantity, l.description, !!l.error])).toEqual([
      [2, "169728", 4, "Nozzle", false],
      [4, "123", 0, "Tip", true],
    ]);
  });
});

describe("BOM matching and submit", () => {
  it("matches 30 lines quickly; 5 bought and 25 asked of everyone make 5 cart lines and one open 25-line request", async () => {
    run++;
    const [buyer, s] = await Promise.all([makeUser(), seller()]);
    const parts = Array.from({ length: 30 }, (_, i) => `BOM${run}-${String(i).padStart(3, "0")}`);
    for (const pn of parts.slice(0, 20)) await listing(s, pn);
    as(buyer);

    const t0 = Date.now();
    const res = await parse(json({ text: parts.map((p, i) => `${p}\t${i + 1}`).join("\n") }));
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(res.status).toBe(200);
    const { lines } = await res.json();
    expect(lines).toHaveLength(30);
    expect(lines.filter((l: { matches: unknown[] }) => l.matches.length === 1)).toHaveLength(20);
    expect(lines[0].matches[0]).toMatchObject({ supplier: "Supplier A", stock: 100 });

    const out = await submit(
      json({
        title: "Line 4 rebuild",
        shipCity: "Hamilton",
        shipRegion: "ON",
        lines: lines.map((l: { partNumber: string; quantity: number; matches: Array<{ productId: string }> }, i: number) => ({
          partNumber: l.partNumber,
          quantity: l.quantity,
          action: i < 5 ? "BUY" : "ASK_ALL",
          productId: i < 5 ? l.matches[0].productId : null,
        })),
      })
    );
    expect(out.status).toBe(200);
    const body = await out.json();
    expect(body.cartLines).toBe(5);
    const cart = await prisma.cart.findUniqueOrThrow({ where: { userId: buyer.id }, include: { items: true } });
    expect(cart.items).toHaveLength(5);
    const r = await prisma.request.findUniqueOrThrow({ where: { id: body.request.id }, include: { items: true, invites: true } });
    expect(r).toMatchObject({ visibility: "OPEN", origin: "BOM", title: "Line 4 rebuild" });
    expect(r.items).toHaveLength(25);
    expect(r.invites).toHaveLength(0);
    expect(r.items[0].partKey).toBe(parts[5].replace(/[^A-Z0-9]/gi, "").toUpperCase());
  });

  it("invites the matched suppliers, found by alternative part numbers too, and opens to all after 24 h", async () => {
    run++;
    const [buyer, a, b, other] = await Promise.all([makeUser(), seller(), seller(), seller()]);
    await listing(a, `AAA${run}-1`);
    await listing(b, `BBB${run}-9`, { alt: `AAA${run}-1` });
    await listing(other, `ZZZ${run}`);
    as(buyer);
    const { lines } = await (await parse(json({ text: `AAA${run}-1\t3\nNOPE${run}\t2` }))).json();
    expect(lines[0].matches.map((m: { orgId: string }) => m.orgId).sort()).toEqual([a.orgId, b.orgId].sort());
    expect(lines[1].matches).toEqual([]);

    const res = await submit(
      json({
        shipCity: "Hamilton",
        lines: [
          { partNumber: lines[0].partNumber, quantity: 3, action: "ASK_MATCHED" },
          { partNumber: lines[1].partNumber, quantity: 2, action: "ASK_ALL" },
        ],
        openToAll: "NEVER",
      })
    );
    expect(res.status).toBe(200);
    const { request } = await res.json();
    const r = await prisma.request.findUniqueOrThrow({ where: { id: request.id }, include: { invites: true } });
    expect(r.visibility).toBe("INVITED");
    expect(r.invites.map((i) => i.supplierOrgId).sort()).toEqual([a.orgId, b.orgId].sort());
    // A line asking everyone overrides "never": the invited get 24 h first.
    expect(r.openToAllAfter!.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
  });

  it("refuses buying more than the stock, a stale listing, and asking matched suppliers on a line with no match", async () => {
    run++;
    const [buyer, s] = await Promise.all([makeUser(), seller()]);
    const p = await listing(s, `LOW${run}`, { stock: 2 });
    as(buyer);
    expect((await submit(json({ lines: [{ partNumber: `LOW${run}`, quantity: 5, action: "BUY", productId: p.id }] }))).status).toBe(400);
    expect((await submit(json({ lines: [{ partNumber: `OTHER${run}`, quantity: 1, action: "BUY", productId: p.id }] }))).status).toBe(400);
    expect((await submit(json({ shipCity: "X", lines: [{ partNumber: `NONE${run}`, quantity: 1, action: "ASK_MATCHED" }] }))).status).toBe(400);
    expect((await submit(json({ lines: [{ partNumber: `LOW${run}`, quantity: 1, action: "SKIP" }] }))).status).toBe(400);
    // Own listings never match.
    as(s.u);
    const { lines } = await (await parse(json({ text: `LOW${run}\t1` }))).json();
    expect(lines[0].matches).toEqual([]);
  });
});
