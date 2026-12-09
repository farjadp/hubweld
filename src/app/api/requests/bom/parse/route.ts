import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg } from "@/lib/org";
import { hiddenUserIds } from "@/lib/blocks";
import { consume, tooManyMessage } from "@/lib/rate-limit";
import { readSheet, SheetError } from "@/lib/sheet";
import { MAX_BOM_LINES, parseBomGrid, parseBomText, type BomParse } from "@/lib/bom";
import { matchPartKeys } from "@/lib/sourcing";

export const dynamic = "force-dynamic";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const textInput = z.object({ text: z.string().max(200_000) });

/**
 * POST — parse a pasted or uploaded BOM and match it against the catalogue.
 * Writes nothing. Open to any signed-in member: an unapproved buyer may see
 * matches before HubWeld approves it to order. Body: JSON `{ text }`, or a
 * multipart form with `file` (.csv / .xlsx).
 */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const limited = await consume(`bom-parse:${me.id}`, { limit: 60, windowMs: 60 * 60_000 });
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });

  let parsed: BomParse;
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof Blob)) return NextResponse.json({ error: "Choose a file." }, { status: 400 });
    if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: "The file is larger than 2 MB." }, { status: 413 });
    try {
      parsed = parseBomGrid(readSheet(Buffer.from(await file.arrayBuffer())));
    } catch (e) {
      if (e instanceof SheetError) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
  } else {
    const body = textInput.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: "Paste the BOM lines." }, { status: 400 });
    parsed = parseBomText(body.data.text);
  }
  if (parsed.lines.length === 0) return NextResponse.json({ error: "No lines found." }, { status: 400 });

  const org = await actingOrg(me);
  const matches = await matchPartKeys(
    parsed.lines.filter((l) => !l.error).map((l) => l.partKey),
    { userId: me.id, orgId: org.orgId, hiddenUserIds: await hiddenUserIds(me.id) }
  );
  return NextResponse.json({
    lines: parsed.lines.map((l) => ({ ...l, matches: l.error ? [] : matches[l.partKey] ?? [] })),
    skippedHeader: parsed.skippedHeader,
    warning: parsed.tooMany ? `Only the first ${MAX_BOM_LINES} lines were read.` : null,
    canOrder: org.buyerApproved,
  });
}
