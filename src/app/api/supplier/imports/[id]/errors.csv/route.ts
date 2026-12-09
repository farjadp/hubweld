import { importBatchFor } from "@/lib/import-access";
import { toCsv } from "@/lib/sheet";
import type { CellError } from "@/lib/inventory-import";

export const dynamic = "force-dynamic";

/** The batch's row errors as CSV: row, column, message. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const a = await importBatchFor(params.id);
  if ("response" in a) return a.response;
  const errors = JSON.parse(a.batch.errorsJson) as CellError[];
  const csv = toCsv([["row", "column", "message"], ...errors.map((e) => [String(e.row), e.column, e.message])]);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="import-errors-${a.batch.id.slice(-8)}.csv"`,
    },
  });
}
