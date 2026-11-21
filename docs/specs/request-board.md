# Spec: Request Board (buyer RFQs, supplier quotes)

Status: built on `feat/request-board` (2026-11-20), web only; mobile screens (§10) still to do
Decisions taken while building, open to change:
- Supplier names are hidden from the buyer until the award ("Supplier A, B…" with verified badge and order count): `ANONYMISE_SUPPLIERS` in `src/lib/requests.ts` (§13 q3).
- Welders cannot post requests (§13 q2).
- A buyer is pushed per new quote; the email digest of new quotes is not built. The buyer is emailed when the request closes.
- Photos reuse `/api/profile/upload`; a request only accepts URLs from HubWeld's own uploads.
Related: [surplus-auction.md](surplus-auction.md) (the two share the "award becomes an order" change in §6), [commission.md](commission.md) (seller commission and supplier payouts)

## 1. Why

Today a buyer can only buy what a supplier has already listed, at the listed price. Distributors and contractors often need a part that is not in the catalogue, in a quantity that changes the price, or delivered by a date. The previous HubWeld build (Django/Vue, `product/models.py: RequestProduct`) had a Request Board for this. It got the idea right, but its code is not reusable (it had no ownership checks, see the comparison review).

The goal is that a buyer posts what they need, approved suppliers send priced quotes, the buyer awards one, and the award becomes a normal `Order`. That way invoicing, exchange-house payments and supplier fulfilment work unchanged.

## 2. Scope

In scope (v1):
- Buyer creates, edits, closes and cancels a request with one or more line items and optional photos.
- Approved suppliers browse open requests and submit one quote per request, which they can revise until the request closes.
- Buyer compares quotes and awards one. The award creates a `PENDING` order.
- The request closes on its own when it reaches its closing time.
- Push notifications and email at each step; report and block support.
- Web first. The API works with mobile Bearer auth from day one, and the mobile screens come in phase 2 (§10).

Out of scope (v1): partial awards across several suppliers, counter-offers or negotiation threads, a public price history, online payment, and currencies other than CAD.

## 3. Roles

| Action | CUSTOMER | SUPPLIER (approved) | SUPPLIER (not approved) | WELDER | ADMIN |
|---|---|---|---|---|---|
| Post a request | yes | yes (distributors buy too) | yes | no | yes, on behalf of a user |
| See open requests | own only | all open | all open | no | all |
| Submit or revise a quote | no | yes, never on its own request | **no**, with the message "Your supplier profile is awaiting approval" | no | no |
| Award a quote | own request | own request | own request | — | yes |

Approval is enforced here, not just shown as a badge. This is deliberate: the review found that approval is cosmetic everywhere else.

Blocks: a supplier blocked by the buyer (or who has blocked the buyer) does not see the request, and a quote attempt returns 404. Use `isBlockedBetween` / `hiddenUserIds` from `src/lib/blocks.ts`.

## 4. Data model (Prisma, both schema files)

```prisma
model Request {
  id            String    @id @default(cuid())
  buyerId       String
  buyer         User      @relation("BuyerRequests", fields: [buyerId], references: [id], onDelete: Cascade)
  title         String
  description   String    @default("")
  // Delivery wish, not a promise.
  neededBy      DateTime?
  shipCity      String
  shipRegion    String    @default("")   // province code for the tax estimate
  shipCountry   String    @default("CA")
  // Whole CAD dollars, like Job.budget. Shown to suppliers only if public.
  targetPriceDollars Int?
  targetPricePublic  Boolean @default(false)
  acceptSubstitute   Boolean @default(true)
  incoterm      String    @default("ANY") // ANY | EXW | FCA | DAP | DDP
  photosJson    String    @default("[]")
  closesAt      DateTime                   // 1 to 30 days after creation
  status        String    @default("OPEN") // OPEN | CLOSED | AWARDED | CANCELLED
  awardedQuoteId String?  @unique
  orderId       String?   @unique          // the order the award created
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  items         RequestItem[]
  quotes        Quote[]

  @@index([status, closesAt])
  @@index([buyerId])
}

model RequestItem {
  id          String   @id @default(cuid())
  requestId   String
  request     Request  @relation(fields: [requestId], references: [id], onDelete: Cascade)
  description String                       // "ER70S-6 0.035\" MIG wire, 33 lb spool"
  brand       String   @default("")
  partNumber  String   @default("")
  quantity    Int
  conditions  String   @default("NEW")     // CSV of accepted conditions: NEW | REFURBISHED | USED
  sortOrder   Int      @default(0)
  quoteLines  QuoteLine[]
}

model Quote {
  id             String    @id @default(cuid())
  requestId      String
  request        Request   @relation(fields: [requestId], references: [id], onDelete: Cascade)
  supplierId     String
  supplier       User      @relation("SupplierQuotes", fields: [supplierId], references: [id], onDelete: Cascade)
  shippingCents  Int       @default(0)     // supplier's freight price, CAD
  leadTimeDays   Int
  validUntil     DateTime                  // >= request.closesAt + 7 days
  note           String    @default("")
  status         String    @default("SUBMITTED") // SUBMITTED | WITHDRAWN | ACCEPTED | REJECTED
  subtotalCents  Int                       // server-computed, never from the client
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt
  lines          QuoteLine[]

  @@unique([requestId, supplierId])
  @@index([supplierId])
}

model QuoteLine {
  id             String      @id @default(cuid())
  quoteId        String
  quote          Quote       @relation(fields: [quoteId], references: [id], onDelete: Cascade)
  requestItemId  String
  requestItem    RequestItem @relation(fields: [requestItemId], references: [id], onDelete: Cascade)
  quantity       Int                         // may be less than asked (partial cover)
  unitPriceCents Int
  condition      String      @default("NEW")
  brand          String      @default("")    // what is actually offered, may be a substitute
  partNumber     String      @default("")
  isSubstitute   Boolean     @default(false)
  // Optional link when the supplier quotes something already in its catalogue.
  productId      String?

  @@unique([quoteId, requestItemId])
}
```

Add the back-relations to `User`: `requests Request[] @relation("BuyerRequests")` and `quotes Quote[] @relation("SupplierQuotes")`. The auction spec adds `SellerAuctions` and `AuctionBids` the same way.

Rules the code enforces:
- `subtotalCents` is computed from `lines` on the server. The client never sends a total. The old build let the client write `total_amount`.
- A quote may skip items (partial cover). It needs at least one line.
- `isSubstitute` lines are rejected when `request.acceptSubstitute` is false.
- Status fields stay strings, as in the rest of the schema. The allowed values live in `src/lib/requests.ts` as `as const` arrays.

## 5. State machine

```
Request:  OPEN ──(closesAt passes)──► CLOSED ──(award)──► AWARDED
            │                             │
            ├──(award before close)───────┴──► AWARDED
            └──(buyer cancels)──► CANCELLED      CLOSED ──(14 days, no award)──► CANCELLED

Quote:    SUBMITTED ──► ACCEPTED   (the awarded one)
              │    └──► REJECTED   (all others, on award or cancel)
              └──► WITHDRAWN       (supplier, only while request is OPEN)
```

- The buyer may award at any time from OPEN or CLOSED. An early award is allowed because the buyer may simply be happy with a quote.
- Quotes can be created or revised only while the request is `OPEN` and `now < closesAt`.
- A buyer may edit a request only while it is `OPEN` and has no quotes. After the first quote, the only changes allowed are extending `closesAt` (once, by up to 14 days) or cancelling.
- **Expiry without a scheduler:** every read treats `OPEN && closesAt < now` as `CLOSED` (`effectiveStatus()` in `src/lib/requests.ts`). A cron endpoint `GET /api/cron/close-requests` (Bearer `CRON_SECRET` only, with no `?secret=` fallback) persists the change, cancels requests that have sat in CLOSED for 14 days without an award, and sends the notifications. Add it to a GitHub Actions workflow running hourly, next to `blog-cron.yml`.
- Cancelling a request rejects all SUBMITTED quotes in the same transaction. This is the same lesson as `rejectPendingBids` in `src/lib/jobs.ts`.

## 6. Award becomes an order (shared with the auction spec)

The award must reuse the existing order, invoice and payment flow rather than start a parallel one.

Schema changes to existing models:

```prisma
model Order {
  // …existing fields…
  source    String  @default("CART") // CART | REQUEST | AUCTION
  sourceId  String?                  // Request.id or Auction.id
}

model OrderItem {
  // …existing fields…
  productId String?   // was String. Null for quoted lines that are not catalogue products.
}
```

- Update `restoreStockFor` (`src/lib/orders.ts`) and `api/supplier/order-items/[id]` so they skip a null `productId`. Today they look the product up by id, and that lookup must become conditional.
- `api-dto.ts` should map a null `productId` to `null` in the mobile DTO. Bump the mobile types.

Award flow, `POST /api/requests/[id]/award` with body `{ quoteId, ship: {name, company, address, city, region, postal, country, phone}, paymentMethod, notes }`, in **one interactive transaction**:

1. `tx.request.updateMany({ where: { id, buyerId: me.id, status: { in: ["OPEN","CLOSED"] } }, data: { status: "AWARDED", awardedQuoteId } })`. If `count === 0`, return 409 "Already awarded or closed". This conditional update is what prevents a double award. Do not copy the check-then-write in `api/jobs/[id]/accept`, which has a race.
2. Load the quote with lines and check `quote.requestId === id` and `status === "SUBMITTED"`. Then check that `validUntil` has not passed.
3. Create the `Order` with `source: "REQUEST"`, `sourceId`, `status: "PENDING"`, the ship fields, and `paymentMethod`. Set `subtotalCents` to the quote subtotal and `shippingCents` to `quote.shippingCents`. Compute tax with `taxQuoteFor(dest)` from `src/lib/totals.ts` on (subtotal + shipping). The flat $15 / free-over-$500 rule does **not** apply, because the supplier priced freight.
4. Create one `OrderItem` per quote line: `supplierId = quote.supplierId`, `nameSnapshot` = brand + part number + item description, plus `priceCents` and `quantity`. Set `productId` to the line's `productId` (nullable).
5. If a line links to a product, decrement its stock with a guard: `updateMany({ where: { id, stock: { gte: qty } }, data: { stock: { decrement: qty } } })`. If `count === 0`, abort with 409. This is the oversell fix the cart checkout also needs.
6. **Commission** ([commission.md](commission.md) §3–§5): copy `COMMISSION_REQUEST_BPS` onto `order.commissionBps` and compute `commissionCents` on the goods. The buyer's total is **not** affected. Create the `SupplierPayout` row (ON_HOLD) for the quote's supplier with gross, commission and net.
7. Mark the quote ACCEPTED and all other SUBMITTED quotes REJECTED, and set `request.orderId`.

After commit:
- Send the same emails as checkout: `sendOrderReceivedToBuyer`, `sendOrderAlertToOps`, `sendOrderAlertToSupplier`.
- Push "Your quote won" to the winner and "Request awarded to another supplier" to the others.

From here, everything else is the existing system: the admin issues an invoice on `/admin/orders/[id]`, records exchange or bank payments, the supplier fulfils lines in `/dashboard/supplier/orders`, and the buyer confirms receipt.

## 7. API

All routes use `getCurrentUser()` (cookie or Bearer) and zod on every body. Ownership is checked on every `[id]` route. A non-owner gets 404, not 403, so the response does not reveal the id exists.

| Method & path | Who | Notes |
|---|---|---|
| `GET /api/requests` | supplier: open, not blocked; buyer: `?mine=1` | Paginated (`?cursor`, 20 per page). Filters: `q` (through `src/lib/search.ts`), `region`, `closingSoon`. |
| `POST /api/requests` | CUSTOMER, SUPPLIER, ADMIN | 1–50 items. `closesAt` must be 1–30 days from now. |
| `GET /api/requests/[id]` | owner, admin, eligible supplier | A supplier sees only **its own** quote. The buyer sees all quotes. The target price is shown only if public. |
| `PATCH /api/requests/[id]` | owner | Allowed only per the edit rules in §5. |
| `POST /api/requests/[id]/cancel` | owner, admin | Rejects open quotes and notifies their suppliers. |
| `POST /api/requests/[id]/photos` | owner | Uses `saveUpload` with the image allowlist, 5 MB each, max 6. |
| `PUT /api/requests/[id]/quote` | approved SUPPLIER | Upserts the caller's quote. The server computes the subtotal. |
| `POST /api/requests/[id]/quote/withdraw` | quote owner | Only while the request is OPEN. |
| `POST /api/requests/[id]/award` | owner, admin | See §6. |
| `GET /api/cron/close-requests` | Bearer `CRON_SECRET` | Idempotent. |
| `GET /api/me/quotes` | SUPPLIER | "My quotes" with the effective request status. |

Rate limits:
- Request creation: 10 per user per day.
- Quote upserts: 30 per supplier per hour.

The project has no limiter yet. Add a small `src/lib/rate-limit.ts` (a DB- or memory-backed fixed window) that the login routes can also use.

## 8. Pages (web)

- **`/requests`:** the supplier's board. Cards show the title, item count, region, closing countdown, and whether the caller has quoted. There is an empty state, and a notice for unapproved suppliers.
- **`/requests/new`:** the buyer form, with dynamic item rows, photos and closing time (default 7 days).
- **`/requests/[id]`:**
  - Buyer view: a side-by-side quote comparison table with one column per supplier. Rows are items, then subtotal, freight, lead time and valid-until. Uncovered items are marked "—" and substitutes are flagged. The award button opens a ship-to sheet prefilled from the buyer's last order.
  - Supplier view: the item list and a quote form with one line per item, an "Include" checkbox, and a substitute toggle. Under the subtotal, a live line reads "HubWeld fee x% of goods, deducted from your payout · You receive $N". It is hidden while the rate is 0.
- **`/dashboard/requests`:** "My requests" (buyer) and "My quotes" (supplier).
- **Admin:** a `/admin/requests` list with a cancel action. Reports gain the target types `REQUEST` and `QUOTE` (`src/app/api/reports/route.ts` `TARGETS` and `resolveTarget`).

Copy follows the existing tone and is English only (the app has no i18n). All money is shown with `formatCents` in CAD, with the indicative USD/EUR conversion where the shop already shows it.

## 9. Notifications

Add `{ type: "request"; requestId: string }` to `PushData` in `src/lib/push.ts`, and handle it in the mobile router so the app does not crash on an unknown type.

| Event | Push | Email |
|---|---|---|
| New quote | buyer | buyer, at most one digest per request per hour |
| Request closing in 24 h with 0 quotes | buyer | — |
| Request closed | buyer ("Compare N quotes") | buyer |
| Quote won | supplier | supplier (the standard order alert) |
| Quote lost or request cancelled | other suppliers | — |
| New request in the supplier's categories | **v2**; needs supplier category preferences | — |

## 10. Mobile (phase 2)

These screens reuse the same API: a `requests` list and detail inside the `(tabs)/sales` stack for suppliers, and "Post a request" from `(tabs)/index` for buyers. The award ship-to form reuses `checkout.tsx` components. No API change should be needed. If one turns out to be required, the API changed in phase 1 by mistake.

## 11. Acceptance criteria

1. Given an approved supplier, when it submits a quote with prices for 2 of 3 items, then the quote is saved and the subtotal equals the sum of `qty × unitPrice` computed on the server, whatever total the client sends.
2. Given an unapproved supplier, when it tries to quote, then it receives 403 with the approval message.
3. Given two award requests sent at the same moment for different quotes, then exactly one succeeds, one order exists, and the other request receives 409.
4. Given a request whose `closesAt` has passed, when a supplier tries to quote, then it receives 400 "Request is closed", even before the cron has run.
5. Given an awarded request, then an order with `source = "REQUEST"` appears in `/admin/orders`, an invoice can be issued and paid with the existing panel, and the order becomes PAID.
6. Given a quote line linked to a product whose stock is lower than the quoted quantity, when the buyer awards it, then the award fails with 409 and nothing is written.
7. Given a cancelled request, then every SUBMITTED quote is REJECTED and its supplier receives a push.
8. A supplier cannot read another supplier's quote through any endpoint.
9. With `COMMISSION_REQUEST_BPS=500`, awarding a quote of $1,000 goods and $80 freight leaves the buyer's total unchanged at $1,080 plus tax. It also creates an ON_HOLD payout with commission $50 and net $1,030.

## 12. Tests (the first in the repo)

Add Vitest with a throwaway SQLite database:
- unit tests for `effectiveStatus`, subtotal computation and the edit rules;
- route tests for the authorisation matrix in §3 and criteria 1–8.

Then extend `prisma/seed-personas.mjs` with two request flows: one awarded, one expired.

## 13. Open questions for Farjad

1. ~~Commission?~~ Decided 2026-11-19: yes. It is a seller commission deducted from the payout; see [commission.md](commission.md). The rate is still open (commission.md §10).
2. Can welders post requests (for consumables on a job), or only customers and suppliers?
3. Should the buyer see supplier names before the award, or anonymised "Supplier A/B/C" until it awards? Anonymity reduces off-platform deals.
