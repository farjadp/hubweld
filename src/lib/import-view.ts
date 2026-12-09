import type { ImportBatch } from "@prisma/client";
import { FIELDS, type Analysis, type CellError, type Mapping } from "@/lib/inventory-import";

export type ImportBatchDto = {
  id: string;
  status: string;
  originalName: string;
  createdAt: string;
  appliedAt: string | null;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  failedCount: number;
  zeroedCount: number;
  zeroMissing: boolean;
};

export type ImportPreviewDto = {
  batch: ImportBatchDto;
  headers: string[];
  mapping: Mapping;
  fields: Array<{ key: string; label: string }>;
  mappingProblems: string[];
  counts: Analysis["counts"];
  rows: Array<{ row: number; action: string; name: string; partNumber: string; sku: string; changed?: string[]; errors: CellError[] }>;
};

export function batchDto(b: ImportBatch): ImportBatchDto {
  return {
    id: b.id,
    status: b.status,
    originalName: b.originalName,
    createdAt: b.createdAt.toISOString(),
    appliedAt: b.appliedAt?.toISOString() ?? null,
    totalRows: b.totalRows,
    createdCount: b.createdCount,
    updatedCount: b.updatedCount,
    unchangedCount: b.unchangedCount,
    failedCount: b.failedCount,
    zeroedCount: b.zeroedCount,
    zeroMissing: b.zeroMissing,
  };
}

export function previewDto(b: ImportBatch, headers: string[], mapping: Mapping, a: Analysis): ImportPreviewDto {
  return {
    batch: batchDto(b),
    headers,
    mapping,
    fields: FIELDS.map((f) => ({ key: f.key, label: f.label })),
    mappingProblems: a.mappingProblems,
    counts: a.counts,
    rows: a.rows.map(({ row, action, name, partNumber, sku, changed, errors }) => ({ row, action, name, partNumber, sku, changed, errors })),
  };
}

/** Preview counts written onto the batch, so history shows what a preview would do. */
export function countsData(a: Analysis) {
  return {
    totalRows: a.counts.total,
    createdCount: a.counts.create,
    updatedCount: a.counts.update,
    unchangedCount: a.counts.unchanged,
    failedCount: a.counts.error,
  };
}
