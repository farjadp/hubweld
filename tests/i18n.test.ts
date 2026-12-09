/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { interpolate, makeT, defineMessages, type Messages } from "@/lib/i18n/translate";
import { localeFromAcceptLanguage, isLocale, dirOf } from "@/lib/i18n/config";

const modules = import.meta.glob("../src/lib/i18n/messages/*.ts", { eager: true }) as Record<string, Record<string, unknown>>;

function allMessages(): [string, Messages][] {
  const out: [string, Messages][] = [];
  for (const [file, mod] of Object.entries(modules))
    for (const [name, value] of Object.entries(mod))
      if (value && typeof value === "object" && "en" in value && "fa" in value) out.push([`${path.basename(file)}:${name}`, value as Messages]);
  return out;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("translate", () => {
  const m = defineMessages({
    en: { hi: "Hello {name}", count: "{n} items", only: "English only" },
    fa: { hi: "سلام {name}", count: "{n} قلم", only: "" },
  });

  it("interpolates and leaves unknown placeholders alone", () => {
    expect(interpolate("a {x} {y}", { x: 1 })).toBe("a 1 {y}");
  });

  it("picks the locale and falls back to English for empty strings", () => {
    expect(makeT(m, "fa")("hi", { name: "Ali" })).toBe("سلام Ali");
    expect(makeT(m, "en")("hi", { name: "Ali" })).toBe("Hello Ali");
    expect(makeT(m, "fa")("only")).toBe("English only");
  });

  it("writes number variables with Persian digits in Persian", () => {
    expect(makeT(m, "fa")("count", { n: 12 })).toBe("۱۲ قلم");
    expect(makeT(m, "en")("count", { n: 1200 })).toBe("1,200 items");
  });
});

describe("locale config", () => {
  it("reads Accept-Language with q-values", () => {
    expect(localeFromAcceptLanguage("fa-IR,fa;q=0.9,en;q=0.8")).toBe("fa");
    expect(localeFromAcceptLanguage("en-US,fa;q=0.5")).toBe("en");
    expect(localeFromAcceptLanguage("de-DE,fa;q=0.7,en;q=0.9")).toBe("en");
    expect(localeFromAcceptLanguage("fr")).toBe("en");
    expect(localeFromAcceptLanguage(null)).toBe("en");
  });

  it("knows direction and rejects unknown locales", () => {
    expect(dirOf("fa")).toBe("rtl");
    expect(dirOf("en")).toBe("ltr");
    expect(isLocale("ar")).toBe(false);
  });
});

describe("message catalogue", () => {
  const all = allMessages();

  it("finds the message modules", () => {
    expect(all.length).toBeGreaterThan(1);
  });

  for (const [name, msgs] of all) {
    it(`${name}: Persian matches English keys and placeholders`, () => {
      expect(Object.keys(msgs.fa).sort()).toEqual(Object.keys(msgs.en).sort());
      for (const key of Object.keys(msgs.en)) {
        const fa = msgs.fa[key];
        expect(fa, `${key} is empty`).not.toBe("");
        expect(placeholders(fa), `${key} placeholders`).toEqual(placeholders(msgs.en[key]));
        // Arabic yeh/kaf instead of Persian ی/ک, and em dashes, read as machine text.
        expect(fa, `${key} has Arabic ي/ك`).not.toMatch(/[يك]/);
        expect(fa, `${key} has an em dash`).not.toMatch(/—/);
      }
    });
  }
});

describe("RTL-safe classes", () => {
  // Physical left/right utilities don't mirror under dir="rtl". Use ms/me,
  // ps/pe, start/end, text-start/end, border-s/e, rounded-s/e instead.
  const banned = /(?:^|[\s"'`{(])(?:[\w[\]&>*:.\-/]+:)*(?:-?(?:ml|mr|pl|pr)-[\w[.]|-?(?:left|right)-(?!1\/2)[\w[.]|text-(?:left|right)(?=[\s"'`})])|border-[lr](?=[\s"'`})-])|rounded-(?:l|r|tl|tr|bl|br)(?=[\s"'`})-]))/;

  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((f) => {
      const p = path.join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : [];
    });
  }

  it("no component uses physical left/right utilities", () => {
    const hits: string[] = [];
    for (const file of walk(path.resolve(__dirname, "../src")))
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        if (banned.test(line)) hits.push(`${path.relative(process.cwd(), file)}:${i + 1}`);
      });
    expect(hits).toEqual([]);
  });
});
