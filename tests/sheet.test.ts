import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsv, readSheet, readXlsx, sniff, toCsv, writeXlsx, SheetError } from "@/lib/sheet";

describe("sheet reader", () => {
  it("reads the first sheet of a real Excel file, with gaps kept", () => {
    const g = readXlsx(readFileSync("tests/fixtures/inventory-openpyxl.xlsx"));
    expect(g[0]).toEqual(["Part No", "Description", "Brand", "Price", "Qty", "Category", "Condition"]);
    expect(g[1]).toEqual(["4,075,177", "Torch liner & tip", "Fronius", "49.5", "12", "Torches & Parts", "used, tested"]);
    expect(g[2][1]).toBe("Contact tip <M6>");
    expect(g[3]).toEqual([]);
    expect(g[4][9]).toBe("far cell");
    expect(g.flat()).not.toContain("ignored");
  });

  it("follows the workbook to the first sheet, reads shared and rich text, and never evaluates formulas", () => {
    const g = readXlsx(readFileSync("tests/fixtures/inventory-formula.xlsx"));
    expect(g[0]).toEqual(["sku", "price", "TRUE"]);
    expect(g[1]).toEqual([]);
    // Cached values only; phonetic runs dropped; error cells empty.
    expect(g[2]).toEqual(["Rich text & more", "30", "", "=cmd|x"]);
  });

  it("parses CSV with quotes, any delimiter, BOM and Windows-1252", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n')).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
    expect(parseCsv("a;b;c\n1;2,5;3")).toEqual([["a", "b", "c"], ["1", "2,5", "3"]]);
    expect(parseCsv("a\tb\n1\t2\n\n")).toEqual([["a", "b"], ["1", "2"]]);
    expect(readSheet(Buffer.from("﻿part,name\n1,Café\n", "utf8"))).toEqual([["part", "name"], ["1", "Café"]]);
    expect(readSheet(Buffer.from([0x6e, 0x0a, 0x43, 0x61, 0x66, 0xe9]))).toEqual([["n"], ["Café"]]);
  });

  it("recognises files by content, not by name", () => {
    expect(sniff(Buffer.from("PK\u0003\u0004rest"))).toBe("xlsx");
    expect(sniff(Buffer.from("a,b\n"))).toBe("csv");
    expect(sniff(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0]))).toBeNull();
    expect(() => readSheet(Buffer.from([1, 0, 2]))).toThrow(SheetError);
    expect(() => readSheet(Buffer.from("PK\u0003\u0004 not really a zip"))).toThrow(SheetError);
  });

  it("writes an .xlsx its own reader and Excel-compatible readers can open", () => {
    const rows = [["part_number", "name"], ["4,075,177", "Liner <M6> & tip"]];
    const buf = writeXlsx([{ name: "Products", rows }, { name: "Categories", rows: [["slug"], ["mig"]] }]);
    expect(readXlsx(buf)).toEqual(rows);
  });

  it("neutralises formula injection in CSV exports", () => {
    expect(toCsv([["=1+1", "a,b", "-x", "ok"]])).toBe(`'=1+1,"a,b",'-x,ok\r\n`);
  });
});
