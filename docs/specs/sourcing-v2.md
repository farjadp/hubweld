# Spec: Sourcing v2, one RFQ model better than both

Status: draft for review · 2026-12-08
Decision (Farjad, 2026-12-08): RFQ-from-stock must be "an improved model, better than both": better than our Request Board v1 and better than HubWeld Production's RFQ → Quote → Order.
Builds on: [request-board.md](request-board.md) (v1, built). Needs: [catalogue-parts.md](catalogue-parts.md) (part numbers), [organizations.md](organizations.md) (who quotes and awards), [multi-currency.md](multi-currency.md) (quote currency), [commission.md](commission.md)

## 1. What each side does well, and where it falls short

| | Request Board v1 (ours) | HubWeld Production |
|---|---|---|
| Starts from | a blank form | the catalogue: cart of stock items → one RFQ per seller |
| Who can quote | every approved supplier | only the seller of the item |
| Lines | up to 50, part number, conditions, substitutes | per item, with country of origin and lead time per line |
| Ends in | an `Order`, with invoice, payment, commission and payout | nothing: accepting a quote never creates an order (`product/serializers.py:482`); the separate deal flow does, but with no ownership checks |
| Gaps | no way to ask one supplier about a listed product; one lead time per quote; the buyer must accept a whole quote or nothing; no back-and-forth | no open market; no comparison; no awarding across suppliers; free-text status that anyone can set |

## 2. The v2 model in one paragraph

**One `Request` serves every entry point.** The buyer starts from a blank form, a product page, the cart, or a pasted or uploaded BOM. Each BOM line is **matched against the catalogue** by part number, so the buyer sees who has it in stock before asking anyone. The request is **open** (every approved supplier), **invited** (only the suppliers the buyer picked, including "the seller of this product"), or both: invited first, then opened to all if nobody answers. Suppliers quote **per line**, with their own lead time, condition and substitute, in their own currency. They may also **decline** with a reason. The buyer compares quotes in a **line × supplier matrix**, can **ask a supplier to revise**, and awards **per line**, to several suppliers at once. Every award becomes **one normal `Order`**, so invoicing, exchange-house payments, commission and payouts work unchanged.

## 3. Entry points

| Entry | Result |
|---|---|
| Blank form (`/requests/new`) | as in v1 |
| **Product page → "Request a quote"** (quantity, needed-by, note) | an INVITED request with one line linked to `productId`, inviting the product's organization. For volume pricing or terms on a listed item |
| **Cart → "Ask for quotes instead"** | one INVITED request per seller organization in the cart, with lines linked to the products (HubWeld Production's flow, made safe) |
| **BOM** (`/requests/new/bom`): paste lines or upload `.csv`/`.xlsx` | lines parsed and matched (§4); the buyer then picks what to do with each line |

## 4. BOM matching

1. Parse lines as `part number, quantity[, brand][, description]`. The paste box accepts tab, comma or semicolon, which covers copying from Excel. Uploads reuse the parser and column mapping from [catalogue-parts.md](catalogue-parts.md) §3.
2. Normalise each part number with `normalisePart()` and look it up in `Product.partKey` and `altPartKeys` among ACTIVE products of approved suppliers. Blocked users are excluded (`src/lib/blocks.ts`).
3. Show, per line: the matches (supplier, shown anonymised if `ANONYMISE_SUPPLIERS` is on; condition; stock; price in the buyer's display currency; lead time), plus "no match".
4. The buyer chooses per line:
   - **Buy now**: the line goes to the cart at the listed price. Only allowed if stock ≥ quantity.
   - **Ask matched suppliers**: the line goes into an INVITED request to those organizations.
   - **Ask everyone**: the line goes into an OPEN request.
5. One submit can therefore produce a cart update and one request. The request may be both INVITED and OPEN: invited suppliers are notified first, and the request opens to all approved suppliers after `openToAllAfter` (default 24 h, or immediately).

Limits: 200 lines per BOM. The 50-line request limit from v1 rises to 200 for BOM-created requests.

## 5. Data model changes (both schema files)

```prisma
model Request {
  // …v1 fields…
  buyerOrgId      String            // organizations.md
  visibility      String  @default("OPEN")  // OPEN | INVITED
  openToAllAfter  DateTime?          // INVITED requests that open later; null = never
  origin          String  @default("FORM")  // FORM | PRODUCT | CART | BOM
  number          String  @unique    // RQ-2026-0001, human readable
  invites         RequestInvite[]
}

model RequestInvite {
  id            String   @id @default(cuid())
  requestId     String
  request       Request  @relation(fields: [requestId], references: [id], onDelete: Cascade)
  supplierOrgId String
  status        String   @default("INVITED") // INVITED | VIEWED | QUOTED | DECLINED
  declineReason String   @default("")         // NO_STOCK | PRICE | LEAD_TIME | NOT_OUR_LINE | OTHER
  declineNote   String   @default("")
  createdAt     DateTime @default(now())
  @@unique([requestId, supplierOrgId])
}

model RequestItem {
  // …v1 fields…
  partKey       String   @default("")
  productId     String?   // set when the line came from a product page, the cart or a BOM match
}

model Quote {
  // …v1 fields…
  supplierOrgId   String
  currency        String  @default("CAD")   // multi-currency.md
  incoterm        String  @default("ANY")
  allowPartial    Boolean @default(true)    // may the buyer award only some lines?
  revision        Int     @default(1)
  revisionRequested Boolean @default(false)
}

model QuoteLine {
  // …v1 fields…
  leadTimeDays    Int                       // per line now; Quote.leadTimeDays becomes the max, computed
  countryOfOrigin String  @default("")
  awarded         Boolean @default(false)
}

model QuoteRevision {          // snapshot of a quote each time the supplier changes it after the first submit
  id        String   @id @default(cuid())
  quoteId   String
  revision  Int
  snapshot  String             // JSON of the quote and lines as they were
  createdAt DateTime @default(now())
  @@unique([quoteId, revision])
}

model QuoteMessage {           // short thread between buyer and one supplier about one quote
  id        String   @id @default(cuid())
  quoteId   String
  fromUserId String
  body      String
  createdAt DateTime @default(now())
  @@index([quoteId, createdAt])
}
```

Request status gains `PARTIALLY_AWARDED`: some lines are awarded and others are still open for quotes or a later award.

## 6. Rules

- **Approval:** only organizations approved to buy can publish a request or award, and only approved suppliers can quote or decline ([organizations.md](organizations.md) §4). An unapproved buyer can still paste a BOM and see matches.
- **Visibility:** an INVITED request is visible only to invited organizations until `openToAllAfter`. Others get 404. An OPEN request behaves as in v1.
- **Declining:** an invited supplier can decline with a reason. The buyer sees "3 invited · 1 quoted · 1 declined (no stock) · 1 not viewed". HubWeld Production had a `rfq_declined` status but no reason.
- **Quoting:** per line, with quantity (may be less than asked), unit price, condition, lead time, origin and substitute. Freight is per quote. The server computes every total, as in v1.
- **Revisions:** a supplier may change a quote while the request is OPEN. Every change after the first submit writes a `QuoteRevision` and notifies the buyer ("Supplier B revised: −4%"). The buyer can **request a revision** with a message. This is the negotiation that v1 had out of scope.
- **Messages:** `QuoteMessage` is for clarifications ("Is this the 400 A version?"). Phone numbers and emails in messages are masked while `ANONYMISE_SUPPLIERS` is on and before the award, to protect the commission. Messages can be reported (existing `Report` with targetType `QUOTE_MESSAGE`).
- **Comparison matrix** (`/requests/[id]/compare`): rows are lines, columns are quotes. Each cell shows the unit price converted to the buyer's display currency (labelled indicative), the lead time, and the condition, with substitutes flagged. Each row highlights the cheapest and the fastest cell. A total row per supplier includes freight. Buttons: "Award cheapest per line", "Award fastest per line", or pick cells by hand.
- **Split award:** the buyer selects cells, at most one quote per line. A quote with `allowPartial = false` can only be awarded whole. The supplier's freight is charged in full for any awarded quote. Lines not awarded stay open until the request closes, and the request is PARTIALLY_AWARDED.
- **Award → one Order** (extends [request-board.md](request-board.md) §6), in one transaction, with the same conditional-update guard against double awards. The guard moves to the line level: `updateMany` on `QuoteLine` where the line is not yet awarded.
  - One `Order` per award action, with `OrderItem`s from every selected line. Each item carries its quote's supplier organization. Our `Order` already supports several suppliers per order, and `SupplierPayout` is one row per supplier per order.
  - Currency: the order is in an enabled order currency ([multi-currency.md](multi-currency.md) §5). Today that is CAD only, so quotes in USD, EUR, AED or TRY are converted to CAD at award, with the spread, and the buyer sees the CAD amount before confirming. Once more order currencies are enabled, the buyer picks one, defaulting to the quote currency when a single quote is awarded.
  - Stock is decremented only for lines linked to a product, with the same guarded `updateMany` as v1.
  - Commission: `COMMISSION_REQUEST_BPS` per supplier payout, as in v1.
- **Expiry and closing:** as in v1 (`effectiveStatus()`, `/api/cron/close-requests`). Quotes past `validUntil` cannot be awarded.
- **Rate limits:** requests 10/day per organization (BOM requests count as one); quote upserts 30/hour per organization; messages 60/hour per user.

## 7. API (additions to v1)

| Method & path | Who | Notes |
|---|---|---|
| `POST /api/requests/bom/parse` | BUY | returns parsed lines + matches; no writes |
| `POST /api/requests` | BUY | body gains `visibility`, `invites[]`, `openToAllAfter`, `origin`, `lines[].productId` |
| `POST /api/products/[id]/request-quote` | BUY | shortcut that creates an INVITED one-line request |
| `POST /api/cart/to-request` | BUY | one INVITED request per seller organization |
| `POST /api/requests/[id]/decline` | SELL, invited org | reason required |
| `POST /api/requests/[id]/quotes/[quoteId]/revision-request` | owner | with a message |
| `GET/POST /api/requests/[id]/quotes/[quoteId]/messages` | owner, quoting org | |
| `POST /api/requests/[id]/award` | owner | body: `{ lines: [{quoteLineId}], currency, ship, paymentMethod, notes }` |
| `POST /api/requests/[id]/open` | owner | opens an INVITED request to all now |

Every route uses `getCurrentUser()` → `actingOrg()`, zod on every body, and 404 for a non-owner.

## 8. Pages

- `/requests/new/bom`: paste box or upload; a match table with a per-line action (buy now, ask matched, ask everyone); a summary before submit.
- Product page: "Request a quote" button next to "Add to cart", shown to signed-in members with BUY.
- Cart: "Ask for quotes instead".
- `/requests/[id]`: invite status strip, quotes list, messages, and the "Compare & award" button.
- `/requests/[id]/compare`: the matrix (§6). On mobile it becomes one card per line with the quotes stacked.
- Supplier: `/dashboard/supplier/requests`, an inbox of invited and open requests, with decline and quote actions.

## 9. Notifications
New: invited ("You're invited to quote on RQ-2026-0042"), declined (to the buyer), revised (to the buyer), revision requested (to the supplier), new message (both), partially awarded and awarded (winners), not awarded (other quoters). Push through `notifyUsers()`. Email for invites and awards.

## 10. Phases

| Phase | Scope | Needs |
|---|---|---|
| 2.1 | INVITED requests, product-page and cart entry points, decline with reason, human-readable numbers | organizations phase 1–2 |
| 2.2 | BOM paste and upload with catalogue matching | catalogue-parts §2 |
| 2.3 | per-line lead time, comparison matrix, split award, revisions and messages | multi-currency |
| 2.4 | mobile screens for all of the above, plus v1's §10 | |

## 11. Acceptance criteria

1. Pasting 30 BOM lines shows matches for every listed part number within 2 seconds. Choosing "buy now" for 5 and "ask everyone" for 25 produces a cart with 5 items and one OPEN request with 25 lines.
2. An INVITED request is invisible (404) to a non-invited supplier until `openToAllAfter`, and visible after it.
3. Awarding line 1 to supplier A and lines 2–3 to supplier B creates one order with two payouts and the right commission per supplier, and leaves line 4 open.
4. Two simultaneous awards of the same line cannot both succeed (test with parallel requests).
5. A quote revision keeps the previous version visible to the buyer, and the award uses the current revision.
6. A message containing an email address shows it masked to the other party before the award.

## 12. Why this is better than both
- It starts from where the buyer is: a product, a cart, a BOM or nothing. Ours started only from nothing, and theirs only from stock.
- It shows stock before asking, so emergency buys do not wait for quotes.
- Invited, then open, gives the buyer control without losing the market.
- Per-line awards across suppliers get the best price and the fastest lead time per part, which neither side could do.
- Declines, revisions and messages make the back-and-forth visible and on-platform, which protects the commission.
- Every path ends in the order, invoice, payment and payout flow we already run, and every route is ownership-checked.
