import { prisma } from "@/lib/prisma";
import { CURRENCIES, type Currency } from "@/lib/currency";
import { getSetting } from "@/lib/settings";
import { isStale, latestRates } from "@/lib/fx";

export type SettingsView = {
  spreadBps: number;
  orderCurrencies: Currency[];
  rates: Array<{ currency: Currency; rate: number | null; asOf: string | null; source: string; stale: boolean }>;
  history: Array<{ key: string; before: string; after: string; by: string; at: string }>;
};

/** What /admin/settings shows: current values, latest rates and the change log. */
export async function settingsView(): Promise<SettingsView> {
  const [spreadBps, orderCurrencies, latest, changes] = await Promise.all([
    getSetting("fx.spreadBps"),
    getSetting("fx.orderCurrencies"),
    latestRates(),
    prisma.appSettingChange.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(changes.map((c) => c.changedById))] } }, select: { id: true, name: true, email: true } });
  return {
    spreadBps,
    orderCurrencies: [...orderCurrencies],
    rates: CURRENCIES.filter((c) => c !== "CAD").map((c) => ({
      currency: c,
      rate: latest[c]?.rate ?? null,
      asOf: latest[c]?.asOf.toISOString() ?? null,
      source: latest[c]?.source ?? "",
      stale: isStale(latest[c]),
    })),
    history: changes.map((c) => {
      const who = people.find((p) => p.id === c.changedById);
      return { key: c.key, before: c.beforeJson, after: c.afterJson, by: who ? `${who.name} (${who.email})` : c.changedById, at: c.createdAt.toISOString() };
    }),
  };
}
