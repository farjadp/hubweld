import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { importBatchFor } from "@/lib/import-access";
import { analyse, FIELDS, gridOf, rowErrors, type Mapping } from "@/lib/inventory-import";
import { SheetError } from "@/lib/sheet";
import { batchDto, countsData, previewDto } from "@/lib/import-view";

export const dynamic = "force-dynamic";

/** A batch: its preview while it is one, else its result and stored errors. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const a = await importBatchFor(params.id);
  if ("response" in a) return a.response;
  const { batch, org } = a;
  if (batch.status !== "PREVIEW") return NextResponse.json({ batch: batchDto(batch), errors: JSON.parse(batch.errorsJson) });
  try {
    const grid = await gridOf(batch.fileName);
    const mapping = JSON.parse(batch.mappingJson) as Mapping;
    return NextResponse.json(previewDto(batch, grid[0], mapping, await analyse(org.orgId, grid, mapping)));
  } catch (e) {
    if (e instanceof SheetError) return NextResponse.json({ error: e.message }, { status: 410 });
    throw e;
  }
}

const fieldKeys = FIELDS.map((f) => f.key) as [string, ...string[]];
const patch = z.union([
  z.object({ mapping: z.partialRecord(z.enum(fieldKeys), z.string().max(200)) }),
  z.object({ status: z.literal("DISCARDED") }),
]);

/** Change the column mapping (the preview runs again), or discard the batch. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const a = await importBatchFor(params.id);
  if ("response" in a) return a.response;
  const { batch, org } = a;
  if (batch.status !== "PREVIEW") return NextResponse.json({ error: `This import is already ${batch.status.toLowerCase()}.` }, { status: 409 });
  const parsed = patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  if ("status" in parsed.data) {
    const done = await prisma.importBatch.update({ where: { id: batch.id }, data: { status: "DISCARDED" } });
    return NextResponse.json({ batch: batchDto(done) });
  }
  const grid = await gridOf(batch.fileName);
  const headers = grid[0];
  // Only headers that exist in the file; an empty value unmaps the field.
  const mapping = Object.fromEntries(Object.entries(parsed.data.mapping).filter(([, h]) => h && headers.includes(h))) as Mapping;
  const analysis = await analyse(org.orgId, grid, mapping);
  const saved = await prisma.importBatch.update({
    where: { id: batch.id },
    data: { mappingJson: JSON.stringify(mapping), errorsJson: JSON.stringify(rowErrors(analysis.rows)), ...countsData(analysis) },
  });
  return NextResponse.json(previewDto(saved, headers, mapping, analysis));
}
