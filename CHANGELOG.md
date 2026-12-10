# Changelog

All notable changes to this project will be documented in this file.

## [0.4.0] - 2026-12-09

Release 2 of 2 for the web batch. Requires the organizations backfill and the
two pre-flight queries on production first (`docs/runbooks/organizations-migration-b.md`);
without them migration B stops the deploy (P3018) before changing anything.

### Added
- **Catalogue parts**: part number, alternative part numbers, condition and
  part details on products; search by part number ranks above text hits.
- **Inventory import** from .xlsx or .csv: column mapping (remembered per
  organization), per-row preview, apply in chunks of 200. Formulas are never
  evaluated; CSV exports guard against formula injection.
- **Multi-currency**: listings and quotes in CAD, USD, EUR, AED or TRY; orders
  priced in an enabled currency at a frozen rate with an FX spread and a CAD
  ledger total; suppliers paid in their payout currency; daily FX refresh
  (cron + admin button); stale rates refuse the order. CAD received is
  recorded on invoices in another currency.
- **Sourcing v2.1–2.3**: request numbers (`RQ-YYYY-NNNN`), invited requests
  (visible only to invited organizations until they open to all), quote
  requests from the product page and cart, BOM paste/upload with catalogue
  matching (up to 200 lines), split award by line across suppliers, quote
  revisions, buyer/supplier message thread, compare matrix.
- **Surplus auction**: lots of up to 200 items, sealed bids, hidden reserve,
  soft close, one award per lot into a PENDING order; `auction-cron` workflow.
- **Company settings (organizations phase 3)**: address book with default and
  billing address, company details, invoices copy the buyer's billing identity.
- **Supplier profile**: richer storefront fields and a public `/suppliers/[id]`
  page for verified suppliers.
- **Persian and RTL (i18n phases 1–2)**: en/fa from a cookie, Vazirmatn font,
  logical (RTL-safe) layout, Persian screens for buyer, sourcing, dashboard and
  auctions; web API errors translated on display; transactional e-mails in the
  recipient's language (`User.locale`).

### Changed
- **Organizations migration B**: owner organization required on products,
  orders, order lines, payouts, requests and quotes; payouts are one row per
  supplier organization per order. `prisma/backfill-organizations.ts` is
  removed (nothing can be left without an owner).
- The whole stack ported to Next 15 / zod 4.

### Database
Ten migrations, applied on boot in this order:
`20261211000000_org_owner_required` (migration B, guarded; runbook),
`20261212000000_product_part_fields`, `20261213000000_inventory_import`,
`20261214000000_multi_currency` (backfills CAD amounts),
`20261215000000_sourcing_invited` (numbers existing requests),
`20261216000000_surplus_auction`, `20261217000000_sourcing_line_award`,
`20261218000000_org_company_settings`, `20261219000000_supplier_profile`,
`20261220000000_user_locale`. No `DROP TABLE` / `DROP COLUMN`.

### Environment
Optional, with defaults: `FX_PROVIDER_URL`, `FX_RATE_AED`, `FX_RATE_TRY`,
`IMPORT_DIR`. GitHub Actions `auction-cron.yml` and the fx-rates step in
`hourly-cron.yml` use the existing `PRODUCTION_DOMAIN` and `CRON_SECRET`.

## [0.3.0] - 2026-12-09

Release 1 of 2 for the web batch. v0.4.0 (migration B and the features built on
it) must follow as a separate deploy after the organizations backfill; see
`docs/releases/v0.3.0-v0.4.0-plan.md`.

### Added
- **Organizations, phases 1–2** (`docs/specs/organizations.md`): every account
  gets a personal organization; companies with memberships (owner, admin,
  member), scopes (buy, sell, finance), e-mail invitations, a team page and an
  organization switcher (web `activeOrgId`, mobile `X-Org` header). Supplier
  products, order lines, quotes and payouts, and buyer orders and requests,
  now belong to an organization; every buyer with BUY sees the company's
  orders. Existing records are adopted lazily on sign-in or by
  `prisma/backfill-organizations.ts`.
- **Admin organization queue** (`/admin/organizations`): approve or refuse a
  company's application to buy or sell. Buyer approval is enforced only for
  accounts created on or after `BUYER_APPROVAL_SINCE`; unset means nobody is
  locked out.
- Sign-up collects the company's country and tax number and e-mails ops when a
  new company needs review.
- Deleting an account leaves the companies it belonged to intact.
- **CI** (`.github/workflows/ci.yml`): type check and tests on SQLite; every
  migration applied to an empty PostgreSQL, drift check against
  `schema.prod.prisma`, and the Docker `next build`, on every pull request.

### Database
- `20261209000000_organizations` (additive: new tables, nullable owner
  columns, indexes) and `20261210000000_org_approval` (one nullable column).
  Both run automatically on boot; no data is rewritten.

### Security
- **Dependencies**: `npm audit --omit=dev` goes from 43 advisories on v0.1
  (2 critical, 39 high, 2 moderate) to 0. `next` 14.2.35 → 15.5.29 (no patched
  14.x exists for the image-optimizer RCE and server-action DoS), `next-auth`
  4.24.15, `zod` 4, `sanitize-html` 2.18.2 (XSS bypasses in the library that
  guards blog HTML), `@tiptap/*` 3.35.2, `postcss` forced to 8.5.34 via
  `overrides`.
- **Sign-in**: web and mobile share one credential check
  (`src/lib/credentials.ts`) on v0.2.0's DB-backed limiter. New
  `LIMITS.loginIp` (30 attempts per IP per 15 min) alongside the existing
  per-email limit. Unknown emails pay a dummy bcrypt compare, so response time
  no longer reveals whether an account exists. The web sign-in page now shows
  the "Too many attempts" message.
- **Registration**: admins creating users from `/admin` are exempt from the
  per-IP limit; bad JSON returns 400; emails are stored lowercased and
  duplicates are checked case-insensitively.
- **Passwords**: minimum 10 characters (max 128) on register, admin user
  creation and password change.
- **Cron endpoint**: the secret is accepted **only** as
  `Authorization: Bearer $CRON_SECRET`. The legacy `?secret=` query form (and
  the unused `x-cron-secret` header) was **removed** and now returns 401.
  Constant-time compare; 500 if `CRON_SECRET` is unset; generic error body.
- **HTTP headers** on every route: CSP, `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`,
  and HSTS in production.

### Changed
- Next 15 migration, including the v0.2.0 Request Board, payout and
  organizations code:
  `params`, `searchParams`, `cookies()` and `headers()` are awaited; zod 4 API
  (`.issues`, `error`, `.prefault()` for the Request Board conditions default).
- Typed NextAuth session (`src/types/next-auth.d.ts`, `src/types/role.ts`,
  includes `SUPPLIER`); all `session.user as any` casts removed.
- Mobile app: client-side password checks match the new 10-character minimum.
  Store builds already shipped check for 8, so an 8–9 character password
  reaches the server and gets a readable 400.

### Tests
- `tests/auth-limits.test.ts`: per-email and per-IP sign-in limits, one answer
  for unknown/wrong/banned, password minimum, lowercased email.

### Docs
- `docs/security/review-2026-12.md`: findings, fixes, what is left, owner
  actions.
- `memory.md`: cron auth, schema overview and directory structure brought in
  line with the code.
- Repo `CLAUDE.md`: agent roles, work rules and merge policy.

## [0.2.1] - 2026-12-08

### Fixed
- **Production build**: `package-lock.json` was generated with npm 11 and failed `npm ci` under npm 10 (Node 20, used by the Dockerfile) with `Missing: @floating-ui/dom@1.8.0`, so the v0.2.0 deploy never built. The lockfile is regenerated with npm 10.

## [0.2.0] - 2026-12-08

### Added
- **Commissions and buyer premium**: each order records its source (`CART`,
  `REQUEST`, `AUCTION`) and the fee rates in force when it was created, so a
  later rate change never alters an existing order. Rates come from
  `COMMISSION_REQUEST_BPS`, `COMMISSION_AUCTION_SELLER_BPS` and
  `BUYER_PREMIUM_AUCTION_BPS` (basis points; unset = 0). See
  `docs/specs/commission.md`.
- **Supplier payouts**: one payout row per supplier per order (gross, fee,
  net, hold, due date, paid reference). `/admin/payouts` lists and records
  payouts, the admin order page shows them, suppliers see theirs at
  `/dashboard/supplier/payouts`. `/api/cron/payouts` releases holds that ran
  out, run hourly by `.github/workflows/hourly-cron.yml`.
- **Request Board**: buyers post what they need, approved suppliers quote,
  the buyer compares quotes side by side and awards one; the award becomes a
  normal order (source `REQUEST`) with an on-hold payout. Pages `/requests`,
  `/requests/new`, `/requests/[id]`, `/dashboard/requests`,
  `/admin/requests`, and reports on requests and quotes.
  `/api/cron/close-requests` closes and expires requests hourly. See
  `docs/specs/request-board.md`.
- **Tests**: Vitest (`npm test`), 50 tests covering fee arithmetic, payout
  ledger, guarded stock, rate limits and every Request Board acceptance
  criterion.

### Security
- **DB-backed rate limiting**: failed sign-ins (10 per 15 min per email, web
  and mobile), sign-ups (5 per hour per IP), requests (10 a day per buyer)
  and quotes (30 an hour per supplier). Counters live in the `RateLimit`
  table so they hold across instances.

### Fixed
- Stock decrement is guarded so two checkouts cannot oversell.
- Payment and payout dates no longer land a day early in Canadian time zones.
- Deleting a user with orders or payouts answers 409 instead of a 500.

### Database
- Migrations `20261119000000_commission_payouts` and
  `20261120000000_request_board`. Additive: new tables `SupplierPayout`,
  `RateLimit`, `Request`, `RequestItem`, `Quote`, `QuoteLine`; new columns on
  `Order` and `OrderItem`; `OrderItem.productId` becomes nullable.

## [Unreleased] - 2026-10-20

### Security
- **Admin API**: every handler under `/api/admin` now goes through one
  `requireAdmin()` guard. The `GET` handlers on the blog post, tag and category
  routes had no check at all, so unpublished drafts were readable by anyone.
- **Blog image upload**: the file extension came from the uploaded filename, so
  an `.html` or `.svg` could be written into a statically served directory.
  Extensions now come from an allowlist and a 5 MB cap applies.
- **Article HTML** is filtered through an allowlist (`sanitize-html`) before it
  is rendered — it is mostly raw model output.
- **Uploaded documents** (résumés) now require a session; images stay public.
  Responses carry `X-Content-Type-Options: nosniff`.
- **Cron secret** moves from the query string to an `Authorization` header, so
  it stops appearing in proxy and platform access logs.
- **Request validation**: the blog and project-board routes passed the request
  body straight into Prisma, which allowed writes to any column. They validate
  with zod like the rest of the API.

### Fixed
- **Uploads no longer vanish on deploy**: the blog upload route wrote to
  `public/uploads`, ignoring `UPLOAD_DIR`, so every blog image was lost on the
  next Railway redeploy.
- **Navbar links were invisible**: `text-white` survived the dark-to-light
  theme change, so Blog / Shop / Jobs / Welders disappeared on hover and when
  active.
- **Net 30 requests were dropped**: checkout collected `paymentMethod`,
  validated it, then discarded it. It is stored on the order and shown in the
  buyer, ops and order-detail views.
- **Sales tax** was a flat 8% — a rate that exists nowhere in Canada — applied
  to CAD orders. It is now derived from the destination province and quoted as
  an estimate, with the total recomputed as the address is typed.
- **Cancelled orders leaked stock**: checkout reserves stock, but no cancel
  path existed. Buyers (while pending) and admins can cancel; the stock goes
  back. A cancelled line no longer blocks an order from reaching `SHIPPED`.
- **Blog views were counted twice** per request and on every crawler hit.
- Low-contrast colours left over from the dark theme (`text-violet-400`,
  `text-amber-300`, `text-brand/60`, small `text-slate-300` copy).
- The undeclared `amber` accent is gone; prices and links follow the documented
  system. `backdrop-blur` removed from the navbar per "no glassmorphism".
- Content images are lazy-loaded; the article cover loads eagerly as the LCP
  element.

### Changed
- **Production migrations**: `docker-entrypoint.sh` ran
  `prisma db push --accept-data-loss` on every boot, which could silently drop
  a production column. It now applies real migrations and fails loudly.
  `prisma/migrations/0_init` is the baseline; existing databases are baselined
  automatically.
- `/jobs` and `/directory` are paginated and ordered in the database instead of
  loading every row and sorting in JavaScript.
- `robots.txt` disallows `/admin`, `/api/`, `/dashboard`, `/cart`, `/checkout`,
  `/orders`, `/login`, `/register`.
- `/admin/project` has a server-side role check like every other admin page.
- README rewritten — it described a Vite app with a `preview` script.
- Removed `hash.js`, `check_links.js` and the tracked empty `prisma/dev2.db`.

## [Unreleased] - 2026-06-01

### Added
- **About Us Section**: Introduced a comprehensive company section with three new pages:
  - `/about`: Company story, mission, and core values with glassmorphism UI.
  - `/about/product`: Detailed feature breakdown of the B2B Marketplace and Service Marketplace.
  - `/about/team`: A sleek, responsive grid displaying founders and leadership with their respective roles, descriptions, and LinkedIn profiles.
- **Team Avatars**: Added actual high-quality photos for all 5 team members (Elyas, Sarvenaz, Farid, Reza, Farjad) to the `/about/team` page.
- **Navbar Update**: Added a new "Company" dropdown menu to the main navigation (Desktop and Mobile) linking to the new About pages.

### Changed
- Translated all newly created About Us and Team pages into formal English for better accessibility and professional presentation.

### Fixed
- Addressed deployment issues on Railway related to SQLite database persistence by communicating the required changes for `.gitignore` and volume mounts.
