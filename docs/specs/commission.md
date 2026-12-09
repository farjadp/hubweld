# Spec: Commission, buyer's premium and supplier payouts

Status: groundwork built on `feat/commission-payouts` (2026-11-19); the request and auction flows that charge fees come next
Used by: [request-board.md](request-board.md), [surplus-auction.md](surplus-auction.md)
Decision (Farjad, 2026-11-19): HubWeld takes a commission on these flows.

## 1. How money moves today, and the gap

The buyer pays **HubWeld**. Ops issues an `Invoice` for the order total and records `Payment`s against it, usually through an exchange house. When the invoice is covered, the order becomes PAID (`src/lib/invoices.ts: settleInvoice`).

Nothing records what HubWeld then owes each supplier. There is no payout model and no commission. Today ops would have to track that outside the system. A commission makes this unworkable, because the amount owed to the supplier is no longer the line total. So this spec adds both:
1. what HubWeld earns on an order, fixed at the moment the order is created;
2. a payout ledger: what HubWeld owes each supplier, and when it was paid.

## 2. The model: who pays what

| Flow | Seller commission (deducted from supplier payout) | Buyer's premium (added to buyer invoice) |
|---|---|---|
| Request Board | **yes** | no |
| Surplus Auction | optional, default 0 | **yes** |
| Shop (cart checkout) | not in this change; the same mechanism can switch it on later (open question 1) | no |

Why it is split this way:
- **Request Board → seller commission.** Buyers compare quotes side by side. A fee added on the buyer's side would make every quote look more expensive than the supplier priced it and invite off-platform deals ("call me, I'll do it without the fee"). A seller commission keeps the comparison honest. Suppliers price it in, as they do on every marketplace.
- **Auction → buyer's premium.** This is the norm in surplus and industrial auctions, and the previous HubWeld build already had a `buyer_premium` per bid. The seller sees a clean hammer price. Bidders see the premium **before** bidding, so there is no surprise.

## 3. Rates are configuration, and fixed onto each order

The rates are business settings, not constants in the code:

| Setting | Meaning | Default |
|---|---|---|
| `COMMISSION_REQUEST_BPS` | seller commission on Request Board orders, in basis points (500 = 5%) | `0` |
| `COMMISSION_AUCTION_SELLER_BPS` | seller commission on auction orders | `0` |
| `BUYER_PREMIUM_AUCTION_BPS` | buyer's premium on auction orders | `0` |

- The settings are read through `src/lib/commission.ts` (`feeRates()`), the same way `currency.ts` reads `FX_RATE_*`. A value that is not a whole number from 0 to 5000 is logged and treated as 0.
- **Built without a minimum commission.** A minimum would also have to be copied onto each order to stay stable when a line is cancelled; add it then if it is ever needed.
- A default of 0 means nothing is charged until Farjad sets the rates on Railway. Shipping the code and switching on the fees are separate steps.
- **The rate is copied onto the order when the order is created.** A later rate change never alters an existing order, invoice or payout. This is the one rule that must not be broken.
- Basis points are integers, so there is no float arithmetic on money. Round with `Math.round` once per order, never per line.

## 4. Data model (both schema files)

```prisma
model Order {
  // …existing fields, plus source/sourceId from request-board.md §6…
  // Fixed at creation, never recalculated.
  commissionBps     Int @default(0)   // seller side
  commissionCents   Int @default(0)
  buyerPremiumBps   Int @default(0)
  buyerPremiumCents Int @default(0)   // included in totalCents
  payouts           SupplierPayout[]
}

// What HubWeld owes one supplier for one order, and when it was paid.
// One row per (order, supplier). The request and auction flows have a single
// supplier per order; cart orders can have several.
model SupplierPayout {
  id              String    @id @default(cuid())
  orderId         String
  order           Order     @relation(fields: [orderId], references: [id], onDelete: Restrict)
  supplierId      String
  supplier        User      @relation("SupplierPayouts", fields: [supplierId], references: [id], onDelete: Restrict)
  grossCents      Int       // the supplier's line totals plus the supplier's freight, before commission
  commissionCents Int
  netCents        Int       // grossCents - commissionCents: what HubWeld sends
  status          String    @default("ON_HOLD") // ON_HOLD | DUE | PAID | CANCELLED
  dueAt           DateTime?
  paidAt          DateTime?
  method          String    @default("")  // BANK_TRANSFER | EXCHANGE | OTHER
  reference       String    @default("")
  notes           String    @default("")
  recordedById    String?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  @@unique([orderId, supplierId])
  @@index([status, dueAt])
  @@index([supplierId])
}
```

- `onDelete: Restrict` is deliberate: a payout is a financial record. Deleting an order or a user must not erase what was paid. The account deletion route already anonymises rather than deletes; check that it still works with this relation.
- Add `payouts SupplierPayout[] @relation("SupplierPayouts")` to `User`.

## 5. Arithmetic

At award time, in the same transaction that creates the order (request-board.md §6, surplus-auction.md §5):

```
goods      = Σ line priceCents × quantity
freight    = the supplier's freight (Request Board: quote.shippingCents; auction: 0 at award)
premium    = round(goods × buyerPremiumBps / 10 000)             // auction only
tax        = round((goods + freight + premium) × taxRate)        // taxQuoteFor(dest)
totalCents = goods + freight + premium + tax                     // what the buyer is invoiced

gross      = goods + freight                                     // the supplier's side
commission = min(goods, round(goods × commissionBps / 10 000))
net        = gross − commission                                  // what HubWeld pays the supplier
```

- Commission is charged on **goods only**, not on freight (the supplier pays the carrier) and not on tax (it is not the supplier's money).
- Tax is collected by HubWeld on the full invoice. Who remits which part is in the accounting notes (§9).
- A test asserts: `totalCents == goods + freight + premium + tax` and `net + commission == gross` for every combination of 0 and non-zero rates.

## 6. Payout lifecycle

```
ON_HOLD ──(order PAID and the supplier's lines FULFILLED and buyer confirmed receipt, or 7 days after fulfilment)──► DUE ──(admin records payment)──► PAID
   └──(order cancelled before payout)──► CANCELLED
```

- The payout row is created with the order, as ON_HOLD. The supplier can see what it will receive from day one. **Shop (cart) orders get payout rows too**, with commission 0, so the ledger covers every order placed from now on. Orders placed before this change have no rows and are settled as before; the admin order page says so.
- It moves to DUE only when **both** the money has arrived (order PAID) and the goods have arrived. "Arrived" means the buyer confirmed receipt (`api/orders/[id]/receive`), or 7 days passed after the supplier marked its lines fulfilled with no dispute. This protects HubWeld from paying out on a sale that will be refunded.
- The transition is done in `src/lib/payouts.ts: syncPayouts(tx, orderId)`, called from `settleInvoice`, the supplier fulfil route, the receive route and the order cancel route, plus the hourly cron (`/api/cron/payouts`) for the 7-day rule. "Paid" means the order has an invoice with status PAID, not the order status, because a Net 30 order can ship before it is paid.
- **Cancelling an order** with payouts still ON_HOLD or DUE marks them CANCELLED. After a payout is PAID, the order can only be cancelled by an admin, who must enter a reason, and the page shows "Supplier already paid; recover offline". No automatic clawback in v1.
- A partial cancellation (one line cancelled by the supplier) recalculates `grossCents`, `commissionCents` and `netCents` on the ON_HOLD row, using the rate stored on the order.

## 7. Screens and API

**Admin**
- `/admin/payouts`: a list filtered by status, with the default view "DUE, oldest first", and the totals of net owed and commission earned this month.
- Recording a payment: method, reference, date and notes. It sets the row to PAID.
- `/admin/orders/[id]`: a "Money" box next to the `InvoicePanel`, showing the goods, freight, premium and tax the buyer pays, and per supplier the gross, commission, net and payout status.
- API:
  - `GET /api/admin/payouts`
  - `POST /api/admin/payouts/[id]/pay`
  - `POST /api/admin/payouts/[id]/note`

  All use `requireAdmin()` and zod.

**Supplier**
- `/dashboard/supplier/payouts`: each order with gross, commission (labelled "HubWeld fee x%"), net and status, plus the totals paid and pending.
- Order detail pages show the same three figures.
- The supplier never sees the buyer's premium or another supplier's lines.

**Buyer**
- The buyer sees the premium as its own invoice line, "Buyer's premium (x%)", wherever the shipping and tax lines appear: on the order page, in emails and on the invoice.
- The buyer never sees the seller commission.

**Before the money changes hands, it is said in words:**
- Quote form: "HubWeld fee: x% of goods, deducted from your payout. You receive $N." This is computed live as the supplier types.
- Auction listing form: the same message, when the seller rate is above 0.
- Bid form: "Your bid $B + buyer's premium x% ($P) + tax. Total due if you win: about $T."
- Terms of Service: add a fees section. The legal-compliance specialist should review it before the rates are switched on.

## 8. Acceptance criteria

1. With all rates at 0, every order created by the new flows has commission, premium and fee lines of 0, and the payout `netCents` equals `grossCents`.
2. With `COMMISSION_REQUEST_BPS=500`, awarding a quote of $1,000 goods and $80 freight gives commission $50, gross $1,080 and net $1,030. The buyer's total is unchanged at $1,080 plus tax.
3. With `BUYER_PREMIUM_AUCTION_BPS=1000`, a winning bid of $2,000 gives a premium of $200. Tax is computed on $2,200, the invoice total is $2,200 plus tax, and the seller's gross is $2,000.
4. Changing an env rate after an order exists does not change that order, its invoice or its payout.
5. A payout becomes DUE only when the order is PAID **and** the goods have arrived (receipt confirmed, or 7 days after fulfilment). Each condition alone leaves it ON_HOLD.
6. A user cannot be hard-deleted while a payout row references them; the account deletion route anonymises instead.
7. A supplier cannot read another supplier's payout through any endpoint.

## 9. Accounting notes to check with the accountant (not legal or tax advice)

1. **The buyer's premium is probably taxable** like the goods (GST/HST on the full invoice). The formula above taxes it. Confirm this.
2. **The seller commission is a service HubWeld sells to the supplier.** It is likely subject to GST/HST, charged to the supplier. Either show it on a monthly commission statement, or net it out on the payout with tax added. The formula above does not yet add tax on the commission. Decide before switching the rate on.
3. HubWeld collects tax on the full invoice, including the goods sold by suppliers. Check with the accountant whether HubWeld is the seller of record (and remits all of it) or an agent (and the supplier remits its part). The answer may change what the invoice must say.
4. Exchange-house fees (`Payment.localFee`) are borne by the buyer today. They do not reduce commission or payouts.

## 10. Open questions for Farjad

1. Should the shop (cart checkout) also charge a seller commission? The model supports it with a fourth setting, `COMMISSION_SHOP_BPS`. Turning it on for products already listed would change suppliers' terms without notice, so it should be announced first.
2. The actual rates: the Request Board commission, the auction buyer's premium, and whether to also take a seller commission on auctions.
3. The payout delay: 7 days after fulfilment, or longer for big-ticket machines?
