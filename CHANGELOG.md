# Changelog

All notable changes to this project will be documented in this file.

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
