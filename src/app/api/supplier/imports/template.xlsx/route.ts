import { importActor } from "@/lib/import-access";
import { templateSheets } from "@/lib/inventory-import";
import { writeXlsx } from "@/lib/sheet";

export const dynamic = "force-dynamic";

/** The import template: columns with a sample row, and sheets of valid categories and conditions. */
export async function GET() {
  const a = await importActor();
  if ("response" in a) return a.response;
  const buf = writeXlsx(await templateSheets());
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="hubweld-inventory-template.xlsx"',
    },
  });
}
