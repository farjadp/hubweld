import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { importBatchFor } from "@/lib/import-access";
import { analyse, applyRows, gridOf, type Mapping } from "@/lib/inventory-import";
import { batchDto } from "@/lib/import-view";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const body = z.object({
  /** "Set stock to 0 for my products not in this file". Needs confirmZeroMissing too. */
  zeroMissing: z.boolean().default(false),
  confirmZeroMissing: z.boolean().default(false),
});

/**
 * Apply a previewed batch. PREVIEW → APPLYING is a conditional update, so a
 * double click or two tabs cannot apply it twice.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const a = await importBatchFor(params.id);
  if ("response" in a) return a.response;
  const { batch, org, me } = a;
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { zeroMissing, confirmZeroMissing } = parsed.data;
  if (zeroMissing && !confirmZeroMissing) {
    return NextResponse.json({ error: "Confirm that products missing from the file should get stock 0." }, { status: 400 });
  }

  const grid = await gridOf(batch.fileName);
  const mapping = JSON.parse(batch.mappingJson) as Mapping;
  const analysis = await analyse(org.orgId, grid, mapping);
  if (analysis.mappingProblems.length) return NextResponse.json({ error: analysis.mappingProblems.join(" ") }, { status: 400 });

  const { count } = await prisma.importBatch.updateMany({ where: { id: batch.id, status: "PREVIEW" }, data: { status: "APPLYING", zeroMissing } });
  if (count === 0) return NextResponse.json({ error: `This import is already ${batch.status.toLowerCase()}.` }, { status: 409 });

  try {
    const r = await applyRows({
      orgId: org.orgId,
      supplierId: me.id,
      batchId: batch.id,
      analysis,
      // An unapproved supplier builds its catalogue as drafts (organizations §4).
      publish: org.supplierApproved,
      zeroMissing,
    });
    const done = await prisma.importBatch.update({
      where: { id: batch.id },
      data: {
        status: "APPLIED",
        appliedAt: new Date(),
        totalRows: analysis.counts.total,
        createdCount: r.created,
        updatedCount: r.updated,
        unchangedCount: r.unchanged,
        failedCount: r.failed,
        zeroedCount: r.zeroed,
        errorsJson: JSON.stringify(r.errors),
      },
    });
    return NextResponse.json({ batch: batchDto(done), errors: r.errors, drafts: !org.supplierApproved });
  } catch (e) {
    await prisma.importBatch.update({ where: { id: batch.id }, data: { status: "FAILED" } });
    throw e;
  }
}
