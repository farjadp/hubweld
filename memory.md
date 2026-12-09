# HubWeld Project Memory & AI Guidelines

> **AI INSTRUCTION:** Read this file carefully before making any structural, logic, or UI changes. It contains the core architecture, rules, and logic for the HubWeld platform.

## 1. Project Overview & Architecture
**HubWeld** is a dual-purpose Next.js platform designed specifically for the welding industry:
1. **B2B Equipment Marketplace:** A store where suppliers can list products, and contractors/welders can purchase equipment.
2. **Service Marketplace:** A platform where clients can post welding projects/jobs, and certified welders can bid on them.

## 2. Tech Stack
- **Framework:** Next.js (v14+) using the **App Router** (`src/app`).
- **Database ORM:** Prisma (`prisma/schema.prisma`).
- **Database Engine:** SQLite (currently using `dev.db`).
- **Authentication:** NextAuth.js (Session-based, checking roles via `session.user.role`).
- **Styling:** Tailwind CSS (configured in `tailwind.config.ts`).
- **Icons:** `lucide-react`.

## 3. Database Schema Overview (Prisma)
Two schema files with the same models: `prisma/schema.prisma` (SQLite, local dev) and `prisma/schema.prod.prisma` (PostgreSQL, copied over `schema.prisma` in the Docker build and entrypoint). Change both together and add a migration under `prisma/migrations/` — production runs `prisma migrate deploy` on boot. Enum-like fields are plain `String`s; the allowed values are in the schema comments.

- **Users:** `User` — `role` is `CUSTOMER` (default) | `WELDER` | `SUPPLIER` | `ADMIN` (typed in `src/types/role.ts`); `banned`, `termsAcceptedAt`, `accessExpiresAt` (time-boxed accounts, e.g. store review). `WelderProfile` and `SupplierProfile` are optional one-to-ones, each with an `approved` flag.
- **Jobs:** `Job` posted by a customer (`status` `OPEN` | `ASSIGNED` | `IN_PROGRESS` | `COMPLETED` | `CANCELLED`, `acceptedBidId`, `photosJson`). `Bid` by a welder (`amount`, `message`, `status` `PENDING` | `ACCEPTED` | `REJECTED`; one per welder per job; pending bids close when a job is cancelled). `Review` (author → subject, per job) and `Message` (per job, from → to).
- **Marketplace:** `ProductCategory` (tree via `parentId`), `Product` (by a supplier; `priceCents` in CAD, `stock`, `status` `DRAFT` | `ACTIVE` | `ARCHIVED`, `featured`), `Cart` / `CartItem`, `Order` (`status` `PENDING` | `PAID` | `SHIPPED` | `COMPLETED` | `CANCELLED`, `paymentMethod` `contact` | `net30`, shipping fields) and `OrderItem` (per supplier, `nameSnapshot`, own `status`).
- **Invoicing:** `Invoice` (`INV-YYYY-NNNN`, CAD, `ISSUED` | `PAID` | `VOID`) and `Payment` (CAD credited plus the exchange-house/local-currency record, `recordedBy` an admin). See §6.
- **Blog:** `Post`, `PostCategory` (tree), `PostTag`, join table `PostToTag`.
- **Internal:** `ProjectBoard` / `ProjectTask` (the admin project board).
- **Mobile & safety:** `MobileSession` (hashed rotating refresh token, device push token), `Report` (user-generated content reports), `UserBlock` (two-way block).

## 4. Crucial AI Coding Rules & Guidelines
- **App Router Rules:** Always use `use client` directives at the very top of files if the component requires state (`useState`, `useEffect`) or browser APIs. Server Components (default) should handle data fetching directly using Prisma.
- **Styling Guidelines (UI/UX):** — "Forged Industrial · Daylight" system (Aug 2026)
  - The app uses a LIGHT theme. Page ground is `ink-900` (#F6F7F9); panels are white (`ink-700`) with `border-slate-200` hairlines. The `ink` scale in tailwind.config.ts is deliberately inverted (900 = lightest).
  - Primary accent is red, reserved for actions/status: `bg-brand` (#C22127), `text-brand`. Never tint whole surfaces red.
  - NO glassmorphism. Flat opaque plates with `shadow-plate` / `shadow-plate-sm`. Shared classes: `.card`, `.input`, `.btn-primary`, `.btn-secondary`, `.badge`, `.label`, `.seam` (weld-seam divider), `.hazard` (stripe).
  - Fonts via next/font: Barlow (body, `font-sans`), Barlow Condensed (headings, `font-display`, uppercase), IBM Plex Mono (`font-mono` for metadata/numbers).
  - Text colors: slate-900 headings, slate-600/700 body, slate-500 muted. Animations: `.forge-rise` (hero), `<Reveal>` component (scroll reveal).
  - Always ensure mobile responsiveness using Tailwind's `md:`, `lg:` prefixes.
- **Database & Deployment:**
  - Local development is SQLite (`prisma/schema.prisma`); production is PostgreSQL (`prisma/schema.prod.prisma`). **A model change must be made in BOTH files.** Avoid features one of them lacks (e.g. `JSON` arrays, native enums).
  - Case-insensitive text search differs between the two, so always filter through `contains()` in `src/lib/search.ts`, never a bare Prisma `contains`.
  - Production applies **migrations** (`prisma migrate deploy` in `docker-entrypoint.sh`), not `db push`. Never reintroduce `--accept-data-loss` on a boot path: it can drop a column and its data silently. `prisma/migrations/0_init` is the baseline.
  - Uploads live on the Railway volume via `UPLOAD_DIR=/app/data/uploads` and are served by `/api/files/<name>`. Always write uploads with `saveUpload()` from `src/lib/uploads.ts` — never straight to `public/`, which is wiped on redeploy.
- **Authentication & Authorization:**
  - Client-side: `useSession()`. Server-side: `getServerSession(authOptions)`.
  - `middleware.ts` only proves someone is **signed in** — it does not check roles. Authorization is per route:
    - Every page under `src/app/admin` must redirect a non-admin (`if (me.role !== "ADMIN") redirect("/dashboard")`). A client-component page needs a server wrapper to do it (see `admin/project/page.tsx`).
    - Every handler under `src/app/api/admin` must start with `requireAdmin()` from `src/lib/admin-guard.ts` — **including `GET`**. Unguarded GETs leaked unpublished drafts once; do not hand-roll a new guard.
  - Validate request bodies with zod before they reach Prisma, and never spread a request body into a Prisma `data` object.

- **Mobile app (Oct 2026):** non-admin API routes get the user from `getCurrentUser()` in `src/lib/current-user.ts` (cookie OR Bearer token), never `getServerSession` directly — otherwise the route silently stops working in the app. New JSON responses use a type from `src/lib/api-types.ts` (keep that file import-free; the app imports it) built by a mapper in `src/lib/api-dto.ts`. Notify the other party with `notifyUsers()` from `src/lib/push.ts` when an action concerns them.

## 5. Automated AI Blog Generation
- **Endpoint:** `/api/cron/generate-article`
- **Function:** Uses OpenAI API (`gpt-4o`) to write and publish SEO/GEO/AIO optimized articles **in English** (the prompt has always been English — this file used to say Persian).
- **Auth:** `Authorization: Bearer $CRON_SECRET` only, compared in constant time. The legacy `?secret=` query form (and the unused `x-cron-secret` header) was removed in v0.2.0 and now gets 401. Never put the secret in a URL: URLs are written to access logs. An unset `CRON_SECRET` returns 500.
- **Trigger:** 3 times a week (Mon, Wed, Fri at 08:00 UTC) via GitHub Actions (`.github/workflows/blog-cron.yml`).
- **Rendering:** article HTML is passed through an allowlist in `src/lib/sanitize.ts` before it reaches a reader. Model output is not trusted markup.
- **Required Secrets:**
  - `OPENAI_API_KEY`: Must be set in `.env` and Railway.
  - `CRON_SECRET`: Must be set in `.env` and Railway, matching the secret used in GitHub Actions.
  - `PRODUCTION_DOMAIN`: Must be set in GitHub Secrets for the Action to ping the right URL.

## 6. Money, Orders & Tax
- **CAD is the settlement currency.** Every `priceCents` and order total is Canadian dollars. USD/EUR are display-only conversions (`src/lib/currency.ts`) and must always be labelled indicative.
- **No payment gateway is connected.** Checkout records an order as `PENDING`, says plainly that nothing was charged, and emails buyer + ops + suppliers. Do not add a UI that implies a card was taken.
- **Invoices and payments** (`Invoice`, `Payment`, `src/lib/invoices.ts`) are the only record that money arrived. Ops issues one live invoice per order and records each payment in `/admin/orders/[id]` — usually a transfer through an exchange house (sarrafi) in the UAE, Turkey or Iraq, with the house, branch, local currency, counter amount, fee, rate and havaleh reference. When payments cover the invoice it becomes PAID and a PENDING order moves to PAID. A voided invoice frees the order; one with payments cannot be voided.
- `paymentMethod` on `Order` is the buyer's request: `contact` or `net30`. Ops acts on it, so it must stay visible in the admin list and the order detail.
- **Stock is reserved at checkout.** Anything that cancels must give it back — use `restoreStockFor()` in `src/lib/orders.ts`. Order status rolls up from its items via `orderStatusFromItems()`.
- **Sales tax** comes from the destination province (`src/lib/totals.ts`) and is an estimate, confirmed on the follow-up call. Shipping: flat CAD $15, free over CAD $500.
- Job budgets and bid amounts are whole dollars (Int), not cents — use `formatDollars`, not `formatCents`.

## 7. Directory Structure
- `src/app/`: Next.js App Router pages — public (`page.tsx`, `about`, `solutions`, `shop`, `welders`, `directory`, `jobs`, `blog`, `app`, `privacy`, `terms`), auth (`login`, `register`), signed-in (`dashboard`, `cart`, `checkout`, `orders`) and `admin/`; plus `sitemap.ts`.
- `src/app/api/`: route handlers — `auth` (NextAuth), `mobile` (app sign-in/refresh, push token), `account`, `me`, `profile`, `jobs`, `welders`, `products`, `categories`, `cart`, `checkout`, `orders`, `supplier`, `reports`, `blocks`, `files` (serves uploads), `cron` (blog generation) and `admin/*` (every handler guarded by `requireAdmin()`).
- `src/middleware.ts`: signed-in check only, no roles (see §4).
- `src/components/`: shared React components (`Navbar`, `Providers`, `RichEditor` (TipTap), `Pagination`, `CurrencySwitcher`, `LegalPage`, …).
- `src/lib/`: server and shared logic — `prisma`, `auth` / `credentials` / `password-policy` / `rate-limit`, `current-user` / `mobile-auth` / `admin-guard`, `api-types` + `api-dto` (JSON shapes shared with the app), `push`, `email*`, `orders` / `invoices` / `totals` / `money` / `currency*`, `sanitize`, `uploads`, `blog*`, `search`, `site`.
- `src/types/`: `next-auth.d.ts` (typed session) and `role.ts`.
- `prisma/`: `schema.prisma` (SQLite dev), `schema.prod.prisma` (Postgres prod), `migrations/`, seed scripts (`seed*.ts`/`.mjs`) and their data files.
- `mobile/`: Expo / React Native app (own `package.json`, `AGENTS.md`). `src/app/` is the expo-router screens (`(tabs)`, `job`, `order`, `product`, `supplier`, `welder`, `account`, sign-in/up, checkout…), `src/components/`, `src/lib/` (`api`, `auth`, `session`, `queries`, `push`, `upload`).
- `store/`: App Store (`ios/`) and Google Play (`play/`) listing material.
- `docs/security/`: security reviews.
- `public/`: static assets — `images/` (`blog`, `products`, `team`, `app-icon.png`), `robots.txt`.
- `Dockerfile`, `docker-entrypoint.sh`: Railway image; the entrypoint swaps in the Postgres schema and runs `prisma migrate deploy`.
