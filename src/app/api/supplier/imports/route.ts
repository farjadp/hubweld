import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { importActor } from "@/lib/import-access";
import { analyse, autoMap, checkGrid, MAX_FILE_BYTES, rowErrors, storeImportFile, type Mapping } from "@/lib/inventory-import";
import { readSheet, sniff, SheetError } from "@/lib/sheet";
import { batchDto, countsData, previewDto } from "@/lib/import-view";

export const dynamic = "force-dynamic";

/** The acting organization's last 20 imports. */
export async function GET() {
  const a = await importActor();
  if ("response" in a) return a.response;
  const batches = await prisma.importBatch.findMany({ where: { organizationId: a.org.orgId }, orderBy: { createdAt: "desc" }, take: 20 });
  return NextResponse.json(batches.map(batchDto));
}

/**
 * Upload an .xlsx or .csv (5 MB, 5,000 rows). Columns are mapped
 * automatically, remembering the organization's last mapping, and the batch
 * comes back as a preview: nothing touches the catalogue until it is applied.
 */
export async function POST(req: Request) {
  const a = await importActor();
  if ("response" in a) return a.response;
  const { me, org } = a;

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose an .xlsx or .csv file." }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: "The file is larger than 5 MB. Split it into smaller files." }, { status: 413 });

  const limited = await consume(`inventory-import:${org.orgId}`, LIMITS.inventoryImport);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });

  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniff(buf);
  if (!kind) return NextResponse.json({ error: "Upload an .xlsx or .csv file." }, { status: 415 });
  let grid;
  try {
    grid = readSheet(buf);
    checkGrid(grid);
  } catch (e) {
    if (e instanceof SheetError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }

  const headers = grid[0];
  const last = await prisma.importBatch.findFirst({ where: { organizationId: org.orgId }, orderBy: { createdAt: "desc" }, select: { mappingJson: true } });
  const remembered = (last ? JSON.parse(last.mappingJson) : {}) as Mapping;
  const mapping = autoMap(headers, remembered);
  const fileName = await storeImportFile(buf, kind);
  const analysis = await analyse(org.orgId, grid, mapping);

  const batch = await prisma.importBatch.create({
    data: {
      organizationId: org.orgId,
      uploadedById: me.id,
      fileName,
      originalName: file.name.slice(0, 200),
      mappingJson: JSON.stringify(mapping),
      errorsJson: JSON.stringify(rowErrors(analysis.rows)),
      ...countsData(analysis),
    },
  });
  return NextResponse.json(previewDto(batch, headers, mapping, analysis));
}
