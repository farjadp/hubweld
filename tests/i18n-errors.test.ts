import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { localizeError } from "@/lib/i18n/errors";
import { errorPatterns, errorText } from "@/lib/i18n/messages/errors";

const root = path.resolve(__dirname, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

/**
 * Error messages a web user can see: route handlers outside admin, mobile-only
 * and cron routes, plus lib code that builds `{ error: "…" }` results.
 */
function webFacingSources(): string[] {
  const skip = ["src/app/api/admin/", "src/app/api/mobile/", "src/app/api/cron/"];
  return [...walk(path.join(root, "src/app/api")), ...walk(path.join(root, "src/lib"))]
    .filter((f) => !skip.some((s) => path.relative(root, f).startsWith(s)))
    .filter((f) => !path.relative(root, f).startsWith("src/lib/i18n/"));
}

/**
 * Strings in web-facing code that are not error messages even though they
 * sit in an `error:` / zod `message:` position. Keep this list short.
 */
const NOT_ERRORS = new Set<string>([
  // sendMail results: logged server-side, never shown to a user.
  "no recipient",
  "not configured",
  "provider returned X",
  // Exchange-rate refresh result for the cron job and admin page.
  "Rate provider unreachable: X",
]);

/**
 * `error: "…"` and zod `message: "…"` literals, and template literals with
 * `${…}` replaced by "X".
 */
function errorLiterals(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/\b(?:error|message):\s*"((?:[^"\\]|\\.)+)"/g)) out.push(JSON.parse(`"${m[1]}"`));
  for (const m of source.matchAll(/\berror:\s*`([^`]+)`/g)) out.push(m[1].replace(/\$\{[^}]+\}/g, "X"));
  return out;
}

describe("API error translations", () => {
  const all = new Map<string, string>();
  for (const f of webFacingSources())
    for (const msg of errorLiterals(readFileSync(f, "utf8")))
      if (!all.has(msg) && !NOT_ERRORS.has(msg) && !/[\u0600-\u06FF]/.test(msg)) all.set(msg, path.relative(root, f));

  it("finds the error messages", () => {
    expect(all.size).toBeGreaterThan(50);
  });

  it("every web-facing error message has a Persian translation", () => {
    const missing = [...all].filter(([msg]) => localizeError(msg, "fa") === msg).map(([msg, f]) => `${f}: ${msg}`);
    expect(missing).toEqual([]);
  });

  it("translations are clean Persian", () => {
    const texts = [...Object.values(errorText), ...errorPatterns.map((p) => p.fa(["X", "X", "X", "X"] as unknown as RegExpMatchArray))];
    for (const t of texts) {
      expect(t).not.toMatch(/[يك]/);
      expect(t).not.toMatch(/—/);
    }
  });

  it("keeps English and unknown messages unchanged", () => {
    expect(localizeError("Sign in required", "en")).toBe("Sign in required");
    expect(localizeError("Something brand new", "fa")).toBe("Something brand new");
    expect(localizeError("Sign in required", "fa")).not.toBe("Sign in required");
  });

  it("translates zod 4 default messages", () => {
    const first = (schema: z.ZodType, v: unknown) => {
      const r = schema.safeParse(v);
      if (r.success) throw new Error("expected a failure");
      return r.error.issues[0].message;
    };
    const samples = [
      first(z.string().min(3), "a"),
      first(z.string().max(2), "abc"),
      first(z.number().min(5), 1),
      first(z.number().positive(), 0),
      first(z.array(z.string()).min(1), []),
      first(z.enum(["a", "b"]), "c"),
      first(z.string(), undefined),
      first(z.number().int(), 1.5),
      first(z.string().email(), "x"),
    ];
    for (const m of samples) expect(localizeError(m, "fa"), m).not.toBe(m);
  });
});
