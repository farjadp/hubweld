import { NextResponse } from "next/server";
import { cronAuthorised } from "@/lib/cron";
import { refreshRates } from "@/lib/fx";

export const dynamic = "force-dynamic";

/**
 * Fetch and store today's exchange rates (docs/specs/multi-currency.md §4).
 * Run hourly by .github/workflows/hourly-cron.yml; it does nothing while every
 * currency has a rate from the last 20 hours. ?force=1 refreshes anyway.
 */
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const force = new URL(request.url).searchParams.get("force") === "1";
  const result = await refreshRates({ force });
  return NextResponse.json(result, { status: result.error ? 502 : 200 });
}
