# Spec: Surplus Auction (sealed-bid stock lots)

Status: draft for review · 2026-11-14 · see also sourcing-v2.md and multi-currency.md (lots need a currency)
Depends on: [request-board.md §6](request-board.md#6-award-becomes-an-order-shared-with-the-auction-spec) (`Order.source`, nullable `OrderItem.productId`) and [commission.md](commission.md) (buyer's premium, optional seller commission, payouts)

## 1. Why

Suppliers and distributors sit on surplus: discontinued consumables, over-ordered wire, a used machine fleet, or job leftovers. A fixed-price listing is a poor fit for this stock, because the seller does not know what it is worth and wants it gone. The previous build had a "Surplus Auction" (`auction/models.py`). In practice it was a sealed-offer lot sale, which is the right format for B2B surplus. But it had no rules: anyone could accept any bid, there was no opening-bid check, a seller could bid on their own lot, and expiry was not enforced. This spec keeps the format and adds the rules.

**Format.** A seller lists a **lot**: one or more items sold together. Buyers submit **sealed bids** until the closing time, and no one sees anyone else's bid. When the lot closes, the seller sees all bids and awards one, or none. The award becomes a normal `Order`.

There is deliberately no live, ascending auction in v1. It needs real-time updates, anti-sniping rules and a much heavier trust model. Sealed bids work with plain request/response and the existing push notifications.

## 2. Scope

In scope (v1):
- An approved supplier creates a lot with items, photos, an optional stock sheet (xlsx/csv/pdf), an opening bid, an optional hidden reserve, and a closing time.
- Eligible buyers place one bid per lot and can raise or withdraw it until the close.
- When the lot closes, the seller sees the bids ranked by amount and awards one within the award window. The award becomes a PENDING order.
- Lots that are not awarded expire on their own.
- Notifications, reports and blocks, and admin moderation.

Out of scope: live bidding, proxy bids, Dutch auctions, splitting a lot across buyers, and deposits or escrow. The buyer's premium **is** in scope, per [commission.md](commission.md).

## 3. Roles

| Action | CUSTOMER | SUPPLIER (approved) | SUPPLIER (not approved) | WELDER | ADMIN |
|---|---|---|---|---|---|
| Create a lot | no | yes | no | no | yes, on behalf of a supplier |
| Browse lots | yes | yes | yes | yes | yes |
| Bid | yes | yes, never on its own lot | no | yes | no |
| Award | — | own lot | — | — | yes |

Blocks between a seller and a bidder hide the lot and reject the bid with 404.

## 4. Data model (both schema files)

```prisma
model Auction {
  id              String    @id @default(cuid())
  sellerId        String
  seller          User      @relation("SellerAuctions", fields: [sellerId], references: [id], onDelete: Cascade)
  title           String
  description     String    @default("")
  location        String                       // pickup city, e.g. "Hamilton, ON"
  shipRegion      String    @default("")       // province code where the lot ships from
  shippingTerms   String    @default("PICKUP") // PICKUP | SELLER_SHIPS | BUYER_ARRANGES
  photosJson      String    @default("[]")
  stockFileUrl    String    @default("")       // optional manifest
  openingBidCents Int                          // public minimum
  reserveCents    Int?                         // hidden; null = no reserve; >= openingBidCents
  opensAt         DateTime  @default(now())
  closesAt        DateTime                     // 1 to 21 days after opensAt
  awardDeadline   DateTime                     // closesAt + 5 days
  status          String    @default("LIVE")   // DRAFT | LIVE | CLOSED | AWARDED | UNSOLD | CANCELLED
  winningBidId    String?   @unique
  orderId         String?   @unique
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  items           AuctionItem[]
  bids            AuctionBid[]

  @@index([status, closesAt])
  @@index([sellerId])
}

model AuctionItem {
  id                   String  @id @default(cuid())
  auctionId            String
  auction              Auction @relation(fields: [auctionId], references: [id], onDelete: Cascade)
  description          String
  manufacturer         String  @default("")
  partNumber           String  @default("")
  quantity             Int
  condition            String  @default("NEW_SURPLUS") // NEW_SEALED | NEW_SURPLUS | NEW_OPEN_BOX | REFURBISHED | USED_TESTED | USED | FOR_PARTS
  productionYear       Int?
  estMarketValueCents  Int?    // seller's claim, shown as "Seller estimate"
  // Optional link: when set, the units are reserved out of catalogue stock while the lot is live.
  productId            String?
  sortOrder            Int     @default(0)
}

model AuctionBid {
  id          String   @id @default(cuid())
  auctionId   String
  auction     Auction  @relation(fields: [auctionId], references: [id], onDelete: Cascade)
  bidderId    String
  bidder      User     @relation("AuctionBids", fields: [bidderId], references: [id], onDelete: Cascade)
  amountCents Int      // for the whole lot, CAD, before tax and shipping
  note        String   @default("")
  status      String   @default("ACTIVE") // ACTIVE | WITHDRAWN | WON | LOST
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@unique([auctionId, bidderId])
  @@index([bidderId])
}
```

Their build stored `bid_price + buyer_premium` per bid and an `AuctionOffer` table. Here one `winningBidId` replaces `AuctionOffer`. The premium is not stored per bid. It is one rate, copied onto the order at award time ([commission.md](commission.md) §3), so every bidder pays the same rule.

## 5. Rules

**Creating a lot**
- At least 1 item and at most 200. An item with a linked product must belong to the seller, and the quantity is checked against stock.
- **Linked stock is reserved.** When the lot goes LIVE, the linked units are decremented from `Product.stock` with the guarded `updateMany(stock >= qty)`. When the lot ends UNSOLD or CANCELLED, they are restored through `restoreStockFor`. This way the same units cannot sell in the shop and in the lot at once.
- Editing is allowed only while the lot has no bids. After the first bid, the seller can only extend the close (once, up to 7 days) or cancel. Cancelling with bids requires a reason; the bidders are notified and the cancellation is logged for admin review.

**Bidding**
- The bid must be at least `openingBidCents`, and the lot must be LIVE with `now < closesAt`.
- A bidder may raise its bid by any amount. Lowering it is not allowed: a bidder who wants less withdraws and bids again, which is visible to the seller as a withdrawal.
- A bid is withdrawable until the close. After the close it is binding until the award deadline. This is shown in the bid form: "Your bid is binding if the seller accepts it before {awardDeadline}".
- Sealed: no bid amount, bid count or bidder identity reaches anyone but the seller and admin before the close. Bidders see only their own bid. The public page shows "Bids are sealed until {closesAt}". The seller may see the bid count while the lot is live (open question 2).
- **Soft close:** a bid placed in the last 10 minutes extends `closesAt` by 10 minutes, at most 6 times. Sealed bids make sniping less of an issue, but this stops last-second games over bid visibility at no cost.

**Close and award**
- The lot is CLOSED when `closesAt` passes. As with requests, this is computed on read through `effectiveStatus()` and persisted by the cron.
- The seller sees the ACTIVE bids ranked by amount, with each bidder's name, city and order history count, and awards one with `POST /api/auctions/[id]/award { bidId }`.
- **Reserve:** if the reserve is set and no bid meets it, the seller may still award any bid; the UI shows "Below your reserve". The reserve is only a hint to the seller and is never revealed to bidders.
- **Award in one transaction:**
  1. Conditional update `auction.updateMany({ where: { id, sellerId: me.id, status: { in: ["LIVE","CLOSED"] }, closesAt: { lte: now } }, data: { status: "AWARDED", winningBidId } })`. If `count === 0`, return 409.
  2. Check that the bid belongs to this auction and is ACTIVE. Their build skipped this check.
  3. Create the `Order` with `source: "AUCTION"`, `sourceId`, `status: "PENDING"`. The subtotal is the bid amount. Set `shippingCents: 0`; freight is agreed and added on the invoice when `shippingTerms` is `SELLER_SHIPS`. Tax comes from `taxQuoteFor`, using the buyer's address when the lot ships and the lot's `shipRegion` for PICKUP. The ship-to fields come from the buyer's default address, or from a "Confirm delivery details" step the buyer completes after winning.
  4. Create **one** `OrderItem` for the whole lot: `quantity: 1`, `priceCents` = the bid, `supplierId = sellerId`, `productId: null`, `nameSnapshot` = "Lot: {title} ({n} items)". Write the item manifest into `Order.notes`. A bid is a price for the lot, so splitting it across lines would invent per-item prices. Linked stock was already reserved at listing, so the line needs no product link.
  5. **Fees** ([commission.md](commission.md) §5):
     - Copy `BUYER_PREMIUM_AUCTION_BPS` onto the order and add `buyerPremiumCents` on top of the bid.
     - Tax is computed on the bid plus the premium, and the premium is included in `totalCents`.
     - Copy `COMMISSION_AUCTION_SELLER_BPS` (default 0) the same way.
     - Create the seller's `SupplierPayout` row (ON_HOLD), with gross = the bid.
  6. Mark the winning bid WON and the others LOST. Linked stock stays decremented, because it was reserved at listing.
- **No award by `awardDeadline`:** the cron marks the lot UNSOLD, the bids LOST, and restores the reserved stock.

**Buyer confirmation step.** The winner has 3 days to confirm the delivery details on the order page. Until they confirm, the order shows "Awaiting buyer details" and ops is not yet asked to invoice. If the winner does not confirm, the admin can cancel the order, which restores the stock, and the seller may re-list. This reuses the existing order cancel route. No new order status is needed: add `buyerConfirmedAt DateTime?` to `Order`.

## 6. API

All routes use zod and `getCurrentUser()`, and every `[id]` route checks ownership. A user without access gets 404.

| Method & path | Who | Notes |
|---|---|---|
| `GET /api/auctions` | anyone signed in | LIVE and recently closed lots, paginated. Filters: `q`, `region`, `condition`, `closingSoon`. |
| `POST /api/auctions` | approved SUPPLIER, ADMIN | Validates items and dates, and reserves linked stock. |
| `GET /api/auctions/[id]` | anyone eligible | The response shape depends on the viewer: the seller and admin get all bids; a bidder gets only its own bid; nobody but the seller and admin ever gets `reserveCents`. |
| `PATCH /api/auctions/[id]` | seller | Only under the edit rules in §5. |
| `POST /api/auctions/[id]/cancel` | seller, admin | Requires a reason once bids exist. Restores stock. |
| `POST /api/auctions/[id]/photos` · `/stock-file` | seller | Images up to 5 MB, max 10. The stock file is xlsx/csv/pdf up to 10 MB and is served only to signed-in users. |
| `PUT /api/auctions/[id]/bid` | eligible bidder | Creates the bid or raises it. Applies the soft close. |
| `POST /api/auctions/[id]/bid/withdraw` | bidder | Only before the close. |
| `POST /api/auctions/[id]/award` | seller, admin | See §5. |
| `GET /api/me/auction-bids` | bidder | My bids, with outcomes. |
| `GET /api/cron/close-auctions` | Bearer `CRON_SECRET` | Closes lots, marks UNSOLD, restores stock, sends notifications. Run it every 10 minutes, which the soft close requires. Idempotent. |

Serialise the response through a DTO function in `src/lib/api-dto.ts` (`auctionForViewer(auction, viewer)`) so the sealed-bid rule lives in one place and no route can leak bids through a raw Prisma `include`.

Rate limit: 60 bid changes per user per hour, using the shared `src/lib/rate-limit.ts` from the request-board spec.

## 7. Pages (web)

- **`/auctions`:** a grid of lot cards showing the cover photo, title, item count, location, opening bid, closing countdown and a "Your bid: $X" chip.
- **`/auctions/[id]`:** a gallery, the items table and the stock-file link, then a bid panel. The panel shows the opening bid, the binding notice, and a raise or withdraw control.
  - The bid panel also shows a live breakdown: "Your bid $B + buyer's premium x% ($P) + tax. Total due if you win: about $T". The premium is also stated on the lot card and in the listing terms, so no winner meets it for the first time on the invoice.
  - The seller sees a bids table after the close (and the count before it), with an award button, a "Below reserve" warning, and the award deadline countdown.
- **`/dashboard/supplier/auctions`:** the seller's lots by status, with "List surplus" creating a new one. The form can pre-fill items from the seller's catalogue products, which links the stock.
- **`/dashboard`:** a new "My auction bids" section next to the existing job bids.
- **Admin:** `/admin/auctions` with a cancel action and a "cancelled with bids" filter. Reports gain the target types `AUCTION` and `AUCTION_BID`.

## 8. Notifications

Add `{ type: "auction"; auctionId: string }` to `PushData`, and handle it in the mobile router.

| Event | Who |
|---|---|
| New bid or raised bid | seller (push only, at most one per lot per 15 minutes) |
| 24 h and 1 h before close | bidders with an active bid |
| Lot closed | seller ("N bids, award by {deadline}"), with push and email; bidders ("Bidding closed, the seller is deciding") |
| Won | winner, by push and email, with the confirm-details link |
| Lost or unsold or cancelled | the other bidders |
| Award deadline in 24 h with no award | seller |

## 9. Mobile (phase 2)

These screens use the same API: an "Auctions" segment in `(tabs)/shop` for browsing and bidding, and "My lots" in the supplier stack. Creating a lot can stay web-only in phase 2, because entering a manifest on a phone is painful.

## 10. Acceptance criteria

1. A bid below the opening bid gets 400. A bid on the bidder's own lot gets 403. A bid after `closesAt` gets 400, even before the cron runs.
2. Before the close, `GET /api/auctions/[id]` as a bidder never contains another bidder's amount or identity, or `reserveCents`. A test asserts this on the raw JSON.
3. A bid in the last 10 minutes moves `closesAt` by 10 minutes, at most 6 times.
4. Award requires `closesAt <= now`. Two awards sent at the same moment produce exactly one order.
5. Awarding a bid that belongs to a different auction gets 404.
6. Listing a lot with linked products decrements their stock. An UNSOLD or cancelled lot restores it exactly once, even if the cron runs twice.
7. An awarded lot produces an order with `source = "AUCTION"` that the admin can invoice and mark paid with the existing panel.
8. An unapproved supplier cannot create a lot.
9. With `BUYER_PREMIUM_AUCTION_BPS=1000`, a winning bid of $2,000 produces an order with a premium of $200 and tax on $2,200. The invoice shows "Buyer's premium (10%)" as its own line. The seller's payout gross is $2,000.

## 11. Tests

Use the same Vitest setup as the request board.
- Unit tests: `effectiveStatus`, the soft-close arithmetic, and the DTO redaction for each viewer type.
- Route tests: criteria 1–8.

Extend `seed-personas.mjs` with three lots: one awarded, one unsold, and one cancelled with bids.

## 12. Build order (both specs)

1. Shared groundwork:
   - Make `OrderItem.productId` nullable and add `Order.source`, `sourceId` and `buyerConfirmedAt`, in a migration in both schemas.
   - Add the guarded stock decrement (and fix cart checkout with it at the same time).
   - Add `rate-limit.ts`, the Vitest setup and the cron workflow.
  - Add the commission fields on `Order`, the `SupplierPayout` model, `src/lib/commission.ts` and `src/lib/payouts.ts`, and the admin and supplier payout pages ([commission.md](commission.md)). Ship all rates at 0.
2. Request Board API, then its pages.
3. Surplus Auction API, then its pages.
4. Mobile screens for both.

Estimates belong to the tech lead's breakdown. The shared groundwork in step 1 is the risky part, because it touches the live order flow.

## 13. Open questions for Farjad

1. ~~Fees?~~ Decided 2026-11-19: yes. There is a buyer's premium, plus an optional seller commission that defaults to 0; see [commission.md](commission.md). The rates are still open.
2. Should the seller see the bid count while the lot is live? It helps sellers but tempts them to shill-bid through a second account.
3. Should welders be able to bid on lots, or only customers and suppliers?
4. Is the 5-day award window and the 3-day buyer confirmation window right for how surplus deals actually close?
