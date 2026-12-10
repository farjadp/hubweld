/**
 * Business settings ops edits in /admin/settings (docs/specs/multi-currency.md §5).
 *
 * Each key has a zod schema and a default. Reads are cached for 60 seconds and
 * never throw: on a read error the default is used and the error logged, so a
 * settings outage cannot stop checkout. Every write is audited in the same
 * transaction.
 */
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { CURRENCIES } from "@/lib/currency";

export const SETTINGS = {
  /** FX spread on converted lines, in basis points (0–500). */
  "fx.spreadBps": { schema: z.number().int().min(0).max(500), default: 100 },
  /** Currencies HubWeld can receive, so orders may be placed in. CAD always. */
  "fx.orderCurrencies": {
    schema: z
      .array(z.enum(CURRENCIES))
      .min(1)
      .refine((a) => a.includes("CAD"), "CAD cannot be turned off.")
      .refine((a) => new Set(a).size === a.length, "Each currency once."),
    default: ["CAD"] as Array<(typeof CURRENCIES)[number]>,
  },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = (typeof SETTINGS)[K]["default"];

const TTL_MS = 60_000;
const cache = new Map<string, { value: unknown; at: number }>();

export function isSettingKey(k: string): k is SettingKey {
  return k in SETTINGS;
}

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as SettingValue<K>;
  const def = SETTINGS[key];
  let value: SettingValue<K> = def.default as SettingValue<K>;
  try {
    const row = await prisma.appSetting.findUnique({ where: { key } });
    if (row) {
      const parsed = def.schema.safeParse(JSON.parse(row.valueJson));
      if (parsed.success) value = parsed.data as SettingValue<K>;
      else console.error(`[settings] stored ${key} is invalid; using the default`);
    }
  } catch (e) {
    console.error(`[settings] reading ${key} failed; using the default`, e);
  }
  cache.set(key, { value, at: Date.now() });
  return value;
}

export class SettingError extends Error {}

/** Validate, write and audit one setting. Throws SettingError on invalid input. */
export async function setSetting(key: SettingKey, raw: unknown, actorId: string): Promise<unknown> {
  const parsed = SETTINGS[key].schema.safeParse(raw);
  if (!parsed.success) throw new SettingError(parsed.error.issues[0]?.message ?? "Invalid value");
  const afterJson = JSON.stringify(parsed.data);
  await prisma.$transaction(async (tx) => {
    const before = await tx.appSetting.findUnique({ where: { key } });
    const beforeJson = before?.valueJson ?? JSON.stringify(SETTINGS[key].default);
    if (beforeJson === afterJson) return;
    await tx.appSetting.upsert({ where: { key }, create: { key, valueJson: afterJson, updatedById: actorId }, update: { valueJson: afterJson, updatedById: actorId } });
    await tx.appSettingChange.create({ data: { key, beforeJson, afterJson, changedById: actorId } });
  });
  cache.delete(key);
  return parsed.data;
}

/** Forget cached values (tests, and after a write from another process). */
export function clearSettingsCache(): void {
  cache.clear();
}
