# Spec: Part-level catalogue and bulk inventory import

Status: draft for review · 2026-12-08
Decision (Farjad, 2026-12-08): market scope is **everything**: welding equipment and consumables, industrial parts, and surplus.
Related: [sourcing-v2.md](sourcing-v2.md) (BOM matching needs these fields), [organizations.md](organizations.md) (imports belong to the organization), [multi-currency.md](multi-currency.md) (listing currency)

## 1. Why

Industrial parts and surplus are bought by part number, not by product name. A buyer pastes "Fronius 4,075,177" or a BOM line, and expects to see who has it, in what condition, and how soon. Our `Product` has `name`, `brand`, `sku` and a `specsJson` blob (`prisma/schema.prisma:151`). Shop search looks only at name, brand and description (`src/app/shop/page.tsx:25`), even though the search box placeholder says "SKUs".

Suppliers with hundreds of lines will not use a one-product-at-a-time form. HubWeld Production had an Excel import with per-row errors and a history (`company/apis.py: InventoryFileUploadApi`). It got the idea right, but it imported straight into the live catalogue inside one transaction, with no preview and no update of existing rows (every upload created duplicates).

## 2. Product fields (both schema files)

```prisma
model Product {
  // …existing fields…
  partNumber        String   @default("")   // manufacturer part number (MPN) as written by the supplier
  partKey           String   @default("")   // normalised: upper-case, only A-Z and 0-9 ("4,075,177" -> "4075177")
  altPartNumbers    String   @default("")   // CSV, normalised the same way in altPartKeys
  altPartKeys       String   @default("")
  condition         String   @default("NEW") // NEW | NEW_SURPLUS | NEW_OPEN_BOX | REFURBISHED | USED_TESTED | USED | FOR_PARTS
  leadTimeDays      Int      @default(0)      // 0 = ships from stock
  warrantyMonths    Int      @default(0)
  datasheetUrl      String   @default("")
  gtin              String   @default("")
  weightGrams       Int?
  countryOfOrigin   String   @default("")     // ISO-3166 alpha-2
  currency          String   @default("CAD")  // listing currency, see multi-currency.md
  importBatchId     String?

  @@index([partKey])
  @@index([organizationId, sku])
}
```

- Conditions are a deliberately shorter list than HubWeld Production's 12, which mixed condition with packaging. Packaging goes in the description.
- `partKey` is computed on the server in one function, `normalisePart()` in `src/lib/parts.ts`, the same one the BOM matcher uses ([sourcing-v2.md](sourcing-v2.md) §4). Never trust a key sent by the client.
- Search (`src/lib/search.ts`) adds `partKey` and `altPartKeys` (exact and prefix match on the normalised query) and `sku`. A part-number hit ranks above a name hit.
- Product page and shop cards show part number, condition, lead time ("In stock" when 0) and warranty.

## 3. Inventory import

### Flow
1. **Upload**: the supplier uploads `.xlsx` or `.csv` (max 5 MB, 5,000 rows), or downloads the template first. The file is saved with `saveUpload()` (`src/lib/uploads.ts`) with an allowlist of those two types, checked by content, not by extension.
2. **Map columns**: headers are matched automatically, by name and common aliases ("MPN", "Part No", "Qty"). The supplier can fix the mapping, and it is remembered for the next upload.
3. **Preview (dry run)**: every row is validated and classified as **create**, **update** (matched by `sku`, or by `partKey` + `condition` when there is no SKU), **unchanged**, or **error** with a reason per cell. Nothing touches the catalogue yet.
4. **Apply**: the supplier confirms. Rows are written in chunks of 200, each chunk in its own transaction, so one bad chunk does not roll back 4,000 good rows. Errors from preview are skipped and listed.
5. **Options at apply time**: "Set stock to 0 for my products not in this file", off by default and with an explicit confirm. This is how a supplier keeps stock in sync with a weekly export.
6. **History**: each batch keeps its counts (created, updated, unchanged, failed), the error report (downloadable as CSV), who uploaded it and when.

### Model
```prisma
model ImportBatch {
  id             String   @id @default(cuid())
  organizationId String
  uploadedById   String
  fileUrl        String
  status         String   @default("PREVIEW") // PREVIEW | APPLYING | APPLIED | FAILED | DISCARDED
  mappingJson    String   @default("{}")
  totalRows      Int      @default(0)
  createdCount   Int      @default(0)
  updatedCount   Int      @default(0)
  unchangedCount Int      @default(0)
  failedCount    Int      @default(0)
  errorsJson     String   @default("[]")      // [{row, column, message}], capped at 1,000 entries
  zeroMissing    Boolean  @default(false)
  createdAt      DateTime @default(now())
  appliedAt      DateTime?
}
```

### Columns
Required: `part_number` (or `sku`), `name` (or `description`), `brand`, `price`, `stock`, `category`.
Optional: every field in §2, plus `currency`, which defaults to the organization's default currency.
- Unknown categories are **not** auto-created, unlike HubWeld Production, which created a category from any spelling. The row fails with "Unknown category" and a list of near matches. Brands are free text, as today.
- Imported products start as `ACTIVE` only if the organization is an approved supplier. Otherwise they are `DRAFT`.
- Parsing uses one maintained library for both formats (SheetJS `xlsx` or `exceljs`, whichever passes `npm audit` at build time). Formulas are read as their cached values and never evaluated.

### API and screens
| Path | Notes |
|---|---|
| `POST /api/supplier/imports` | upload + auto-mapping; returns the batch in PREVIEW |
| `PATCH /api/supplier/imports/[id]` | change the mapping; re-runs the preview |
| `POST /api/supplier/imports/[id]/apply` | conditional update `PREVIEW → APPLYING` so a double click cannot apply twice |
| `GET /api/supplier/imports` and `/[id]/errors.csv` | history and error report |
| `/dashboard/supplier/products/import` | stepper: upload, map, preview table with filters, apply |
| `GET /api/supplier/imports/template.xlsx` | template with a sample row and a sheet listing valid categories and conditions |

All routes need the SELL scope ([organizations.md](organizations.md) §4). Rate limit: 10 uploads per organization per hour.

## 4. Acceptance criteria

1. A 2,000-row file previews in under 10 seconds and shows the exact create/update/error counts that apply then produces.
2. Uploading the same file twice creates nothing the second time: every row is "unchanged".
3. A row with a bad price or an unknown category is reported with the row number and column, and the rest are imported.
4. Searching "4075177", "4,075,177" or "4 075 177" finds a product whose part number is "4,075,177", and finds one listed under it as an alternative part number.
5. "Set missing to 0" never touches another organization's products (test).

## 5. Out of scope
Scheduled imports from a supplier's URL or FTP, image import by URL, and per-buyer price lists (HubWeld Production's `global_discount`, which they stored but never applied).
