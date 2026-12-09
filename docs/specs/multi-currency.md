# Spec: Multi-currency (CAD, USD, EUR, AED, TRY)

Status: draft for review · 2026-12-08
Decision (Farjad, 2026-12-08): quotes and prices may be in Canadian dollars, US dollars, euros, UAE dirhams and lira.
Confirmed (Farjad, 2026-12-08):
- "Lira" is the Turkish lira (TRY).
- The FX spread defaults to 1% and must be editable in the admin settings (§5).
- **For now we can only receive CAD.** So every order is in CAD until ops enables another order currency in the admin settings. The other four are listing, quote and display currencies, converted into CAD at checkout or award.
Related: [commission.md](commission.md), [sourcing-v2.md](sourcing-v2.md), [catalogue-parts.md](catalogue-parts.md), [organizations.md](organizations.md)

## 1. Today

CAD is the only real currency. Every `priceCents` and order total is CAD. USD and EUR are display-only conversions from a stored table (`src/lib/currency.ts:19-34`), always labelled indicative (`memory.md` §6). Payments record the local currency handed over at the exchange-house counter, but the credited amount is CAD.

## 2. The rule: price in any, transact in one, account in CAD

1. **Listing currency.** A product, a quote or an auction lot is priced in one of the five currencies, chosen by the seller. The default is the organization's `defaultCurrency`.
2. **Order currency.** Every order has exactly one currency, chosen by the buyer at checkout or award from the **enabled order currencies** (§5; today only CAD, so the choice is hidden and every order is CAD). Every amount on the order, its invoice and its payments is in that currency. This is what the buyer owes, and it is firm, not indicative.
3. **Ledger currency.** Every order also stores its CAD equivalent, fixed at creation, for reporting, tax and accounting. Commission is computed in the order currency and also stored in CAD.
4. **Payout currency.** A supplier is paid in its organization's `payoutCurrency`. The payout is computed from the supplier's **own listing prices**, so a supplier who listed in EUR and is paid in EUR carries no exchange risk. HubWeld carries the risk between the buyer's currency and the supplier's currency, and covers it with the FX spread (§4).

## 3. Data model (both schema files)

All five currencies use 2 minor units (cents, fils, kuruş), so `…Cents` integers keep working. A rename to `…Minor` is not needed.

```prisma
model FxRate {                    // units of `currency` per 1 CAD, one row per day per currency
  id         String   @id @default(cuid())
  currency   String                 // USD | EUR | AED | TRY
  rateMicros Int                    // e.g. 0.7266 USD per CAD -> 726600
  source     String                 // provider name
  asOf       DateTime
  createdAt  DateTime @default(now())
  @@unique([currency, asOf])
}

model Product        { currency String @default("CAD") }   // priceCents is in this currency
model Quote          { currency String @default("CAD") }

model Order {
  // …existing fields; every *Cents is now in `currency`…
  currency          String @default("CAD")
  fxRateMicros      Int    @default(1000000) // order currency per 1 CAD at creation
  fxSpreadBps       Int    @default(0)       // copied from settings at creation, like commissionBps
  totalCadCents     Int    @default(0)       // ledger value, fixed at creation
  commissionCadCents Int   @default(0)
}

model OrderItem {
  // priceCents stays: unit price in the ORDER currency, what the buyer pays
  listCurrency      String @default("CAD")   // the seller's currency for this line
  listPriceCents    Int    @default(0)       // the seller's own unit price, the basis of its payout
}

model Invoice        { currency String @default("CAD") }  // always = order.currency
model Payment {
  // amountCents now means: credited, in the invoice currency (was: CAD)
  currency          String @default("CAD")
  cadCreditedCents  Int?                     // what reached our CAD account, when known
  // local* fields unchanged: what the buyer handed over at the counter
}
model SupplierPayout {
  currency          String @default("CAD")   // = supplier org payoutCurrency at order creation
  fxRateMicros      Int    @default(1000000) // payout currency per 1 CAD at creation
  // goods/freight/gross/commission/net cents are in `currency`
}
```

The migration sets every existing row to CAD with rate 1,000,000, so history is unchanged.

## 4. Conversion

- `convert(amountCents, from, to, rates)` lives in `src/lib/currency.ts`. It goes through CAD with the rate snapshot and rounds half up **once per line total**, never per unit.
- **FX spread:** when a line's listing currency differs from the order currency, the buyer's line price is the converted amount × (1 + spread/10,000). The spread is the `fx.spreadBps` admin setting (§5; 0–500, default 100 = 1%) and is copied onto the order. Same-currency lines get no spread. The checkout shows "includes currency conversion" next to every converted line.
- **Rates:** a daily cron `GET /api/cron/fx-rates` (Bearer `CRON_SECRET`, added to `hourly-cron.yml` with a once-a-day guard) fetches the four rates from the current provider (exchangerate-api.com, the source named in `currency.ts`) and stores them in `FxRate`. The display table in `currency.ts` reads the latest rows, falling back to the env overrides and then to the built-in defaults.
- **Staleness:** if the newest rate for a currency is older than 72 hours, orders in that currency are blocked with "Rates are being updated, please try again shortly", and ops is emailed. TRY moves fast, and a stale rate would sell at a loss.
- **Sanity check:** AED is pegged to USD (3.6725). If the AED/USD cross rate is more than 1% off the peg, reject that day's rates and alert ops.

## 5. Admin settings

Today the business rates are environment variables (`COMMISSION_*`, `FX_RATE_*`), so changing one needs a Railway redeploy. This spec adds a settings store that ops edits in the admin panel.

```prisma
model AppSetting {
  key         String   @id          // "fx.spreadBps", "fx.orderCurrencies"
  valueJson   String                // validated by a zod schema per key
  updatedById String?
  updatedAt   DateTime @updatedAt
}

model AppSettingChange {             // audit: every edit, who, before and after
  id          String   @id @default(cuid())
  key         String
  beforeJson  String
  afterJson   String
  changedById String
  createdAt   DateTime @default(now())
  @@index([key, createdAt])
}
```

- `src/lib/settings.ts` exposes `getSetting(key)`, typed, with a zod schema and a default per key. Values are cached for 60 seconds. On a read error it falls back to the default and logs, and it never throws into checkout.
- Page `/admin/settings`, section **Currency**:
  - **FX spread** in percent (0.00–5.00, two decimals, stored as bps), with the line "Applies to new orders only; existing orders keep the spread they were created with."
  - **Order currencies:** checkboxes for the five. CAD is always on and cannot be unchecked. Enabling another currency asks ops to type the currency code to confirm that HubWeld can receive it.
  - **Rates:** read-only table of the latest `FxRate` rows with their age, a "Refresh now" button that calls the cron route, and a red badge when a rate is over 72 hours old.
  - Change history from `AppSettingChange`.
- API: `GET/PATCH /api/admin/settings`, guarded by `requireAdmin()` including GET (`memory.md` §4), with zod per key and an audit row in the same transaction.
- Later: the commission rates in [commission.md](commission.md) §3 can move to the same page with the same rule (copied onto each order). That is a separate change.

## 6. Where currency appears

| Place | Behaviour |
|---|---|
| Currency switcher (display) | five options; prices not in the chosen currency are labelled "≈" and indicative |
| Product page | price in its listing currency, plus "≈ X" in the display currency |
| Cart | lines in mixed listing currencies; the total is in the order currency (CAD while it is the only enabled one), with each conversion visible |
| Quote form | the supplier picks the quote currency (default: org) |
| Comparison matrix ([sourcing-v2.md](sourcing-v2.md) §6) | each cell in the quote currency + "≈" in the display currency; the "cheapest" highlight uses the converted values |
| Award / checkout | the buyer confirms the order currency; amounts become firm |
| Invoice and its PDF | in the order currency, with the tax number lines from [organizations.md](organizations.md) §3 |
| Admin payment form | amount credited in the invoice currency; optional CAD credited; local counter fields as today |
| Payouts | in the supplier's payout currency |
| Reports and admin totals | CAD ledger values |

## 7. Tax
Canadian sales tax (`src/lib/totals.ts`) is computed in the order currency for Canadian destinations, exactly as today but on converted amounts. For destinations outside Canada, the tax estimate is 0 and the invoice says that import duties and VAT are the buyer's. This must be confirmed with the accountant (see commission.md §9).

## 8. Acceptance criteria
1. With only CAD enabled, a buyer orders a CAD product and a EUR product in one order. The EUR line is converted to CAD with the spread shown, the order is in CAD, and no currency choice appears at checkout.
1. After ops enables USD, the same cart can be ordered in USD, and the order stores the USD amounts, the rate, the spread and the CAD ledger total.
1. Ops changes the spread from 1% to 1.5% in `/admin/settings`. New orders use 1.5%, existing orders keep 1%, and the change appears in the history with who made it.
2. Changing the rates after the order never changes the order, invoice or payout amounts (test).
3. A supplier that lists in EUR and is paid in EUR receives a payout equal to its EUR prices minus commission, whatever the order currency.
4. With TRY rates 73 hours old, a TRY checkout is refused and ops is emailed. CAD checkouts still work.
5. Existing orders read as CAD with rate 1 and display exactly as before.

## 9. Out of scope
Card payments in foreign currencies, automatic payouts through a payment provider, hedging, and per-supplier rates.

## 10. Decided (2026-12-08)
1. Lira = TRY.
2. FX spread default 1%, editable in `/admin/settings` (§5).
3. Only CAD can be received for now: `fx.orderCurrencies` defaults to `["CAD"]`.
