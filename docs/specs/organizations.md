# Spec: Organizations and teams (company accounts without a rewrite)

Status: draft for review · 2026-12-08
Decision (Farjad, 2026-12-08): we want company accounts like HubWeld Production's, without re-architecting the app or rewriting it. This spec is the recommended way to get there (option B in [../compare/hubweld-production-vs-ours.md](../compare/hubweld-production-vs-ours.md) §ه).
Related: [catalogue-parts.md](catalogue-parts.md), [sourcing-v2.md](sourcing-v2.md), [multi-currency.md](multi-currency.md), [commission.md](commission.md)

## 1. Why

Today every record belongs to one `User`: products (`Product.supplierId`), orders (`Order.buyerId`), requests, quotes and payouts. A supplier with three salespeople must share one password, and a buyer's colleagues cannot see each other's orders. B2B buying and selling is done by teams, so this blocks selling to any company bigger than one person.

HubWeld Production solved it by making `Company` the owner of everything (`company/models.py`, `user/models.py: CustomUser.company`). Copying that would mean rewriting every ownership check, every DTO and the mobile app, and it does not fit the welder jobs marketplace, where the parties really are individuals.

## 2. The idea: an organization *on top of* the user

- Add `Organization` and `Membership`. A user acts **on behalf of** an organization.
- **Every user gets a personal organization** at sign-up, and existing users get one in a backfill. Nothing breaks for a one-person account: it is simply an organization with one member.
- Owned B2B records gain an `organizationId` column next to the user column they already have. The user column stays and keeps its meaning: *who did it* (the actor). The organization column means *whose it is* (the owner).
- Access becomes "a member of the owning organization with the right scope", checked through **one helper**, instead of `record.supplierId === me.id` spread across routes.
- The welder jobs marketplace (`Job`, `Bid`, `Review`, `Message`, `WelderProfile`) stays user-owned. A welder never sees organizations in the UI.

What this gets us compared to HubWeld Production's model:
- The same team features (invite, roles, shared inventory, shared deals, one sales contact).
- A user can belong to more than one organization (a consultant, or a person who works for two companies). Theirs allowed one (`ForeignKey`).
- Roles are enforced on the server. Theirs stored `role` and `is_admin` and never checked them.

## 3. Data model (both schema files)

```prisma
model Organization {
  id                  String    @id @default(cuid())
  name                String
  slug                String    @unique
  kind                String    @default("PERSONAL") // PERSONAL | COMPANY
  // Supplier approval moves here from SupplierProfile.approved (kept in sync during the transition).
  isSupplier          Boolean   @default(false)
  supplierApprovedAt  DateTime?
  // Decided 2026-12-08: an organization needs approval to BUY as well as to sell.
  buyerApprovedAt     DateTime?
  approvalNote        String    @default("")   // why it was approved or refused, seen by admins only
  // Who gets incoming requests, quotes and orders by default (HubWeld Production's "main sales contact").
  salesContactUserId  String?
  defaultCurrency     String    @default("CAD")   // see multi-currency.md
  payoutCurrency      String    @default("CAD")
  // Billing identity (see §8 phase 3)
  legalName           String    @default("")
  taxNumber           String    @default("")      // GST/HST, VAT, TRN …
  country             String    @default("")
  createdAt           DateTime  @default(now())
  updatedAt           DateTime  @updatedAt
  memberships         Membership[]
  invitations         Invitation[]
}

model Membership {
  id             String       @id @default(cuid())
  organizationId String
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  userId         String
  user           User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  role           String       @default("MEMBER") // OWNER | ADMIN | MEMBER
  scopes         String       @default("BUY,SELL") // CSV of BUY | SELL | FINANCE
  createdAt      DateTime     @default(now())

  @@unique([organizationId, userId])
  @@index([userId])
}

model Invitation {
  id             String       @id @default(cuid())
  organizationId String
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  email          String
  role           String       @default("MEMBER")
  scopes         String       @default("BUY,SELL")
  tokenHash      String       @unique   // SHA-256 of the emailed token, like MobileSession.refreshHash
  invitedById    String
  expiresAt      DateTime                // 7 days
  acceptedAt     DateTime?
  revokedAt      DateTime?
  createdAt      DateTime     @default(now())

  @@index([organizationId])
}
```

Owner columns added to existing models. Each is nullable in the first migration, backfilled, and made required in a later migration (§7):

| Model | New column | Existing actor column (kept) |
|---|---|---|
| `Product` | `organizationId` | `supplierId` = who listed it |
| `Order` | `buyerOrgId` | `buyerId` = who placed it |
| `OrderItem` | `supplierOrgId` | `supplierId` |
| `SupplierPayout` | `supplierOrgId` (`@@unique([orderId, supplierOrgId])` replaces `[orderId, supplierId]`) | `supplierId` |
| `Request` | `buyerOrgId` | `buyerId` |
| `Quote` | `supplierOrgId` (`@@unique([requestId, supplierOrgId])`) | `supplierId` |
| `Cart` | none: a cart stays per user; checkout asks which organization to buy for | |
| `SupplierProfile` | `organizationId @unique` | `userId` (kept until phase 1 ends) |

`User` gets `activeOrgId String?`. It is the organization the user is acting for. On the web it is stored on the user row, and the mobile app sends it as an `X-Org` header that must match a membership.

## 4. Roles and scopes

| | OWNER | ADMIN | MEMBER |
|---|---|---|---|
| Invite, remove members, change roles | yes | yes, but cannot touch an OWNER | no |
| Edit organization profile, billing identity, currencies | yes | yes | no |
| Delete organization, transfer ownership | yes | no | no |

Scopes decide what a member does day to day. They are independent of role:
- **BUY**: cart checkout, create and award requests, see the organization's orders as buyer.
- **SELL**: manage products and inventory imports, quote on requests, fulfil received order lines.
- **FINANCE**: see payouts, invoices and payments, and edit payout details.

OWNER and ADMIN implicitly hold all scopes. The last OWNER cannot leave or be demoted. The server enforces this with a conditional update, not a read-then-write.

### Approval to buy and to sell (decided 2026-12-08)

Both sides need approval:

| | Not approved | Approved |
|---|---|---|
| Buy (`buyerApprovedAt`) | can browse, see prices, fill a cart and draft a request; **cannot** check out, publish a request, award or bid | everything with BUY |
| Sell (`supplierApprovedAt`) | can build its catalogue and run imports as DRAFT; **cannot** publish products or quote | everything with SELL |

- Sign-up asks the organization to apply to buy, to sell, or both, with legal name, country, tax number (optional) and website. Admins review in `/admin/organizations`: a queue with approve buy, approve sell or refuse (with a note), and the applicant is emailed and pushed.
- The checks live in `requireScope()`. BUY also requires `buyerApprovedAt`, and SELL publishing also requires `supplierApprovedAt`. The UI shows "Your company is awaiting approval" instead of a disabled button with no reason, on web and mobile.
- The welder jobs marketplace is unaffected: customers post jobs and welders bid as individuals, as today.
- **Existing accounts are grandfathered.** The backfill sets `buyerApprovedAt` on every existing organization, because they can buy today and taking that away would break live customers. Approval applies to organizations created after release.

## 5. Authorization: one helper

New `src/lib/org.ts`:

```ts
export type Scope = "BUY" | "SELL" | "FINANCE";
export async function actingOrg(me: CurrentUser): Promise<{ orgId: string; role: Role; scopes: Set<Scope> }>;
export async function requireScope(me: CurrentUser, scope: Scope): Promise<ActingOrg>;          // 403 if missing
export function ownedBy(org: ActingOrg, ownerOrgId: string | null): boolean;                    // the record check
```

Rules:
- Every route that today compares `supplierId`/`buyerId` with `me.id` switches to `ownedBy(await actingOrg(me), record.xxxOrgId)`. A non-member still gets **404, not 403**, as today (`src/app/api/orders/[id]/route.ts:16-18`).
- Queries filter by organization in the `where` clause (`where: { buyerOrgId: org.orgId }`), never by loading the record and checking afterwards.
- `getCurrentUser()` (`src/lib/current-user.ts`) stays the only way a route finds the user. `actingOrg()` is built on it, so web cookies and mobile Bearer tokens both work.
- ADMIN users (platform staff) keep their existing bypass through `requireAdmin()`.
- A test matrix in `tests/organizations.test.ts` covers every route in §6 × {owner, member with scope, member without scope, outsider}. This is the acceptance gate for each phase.

## 6. Screens and API

| Path | Who | Notes |
|---|---|---|
| `GET/PATCH /api/org` | members / OWNER, ADMIN | the acting organization |
| `GET /api/org/members` | members | |
| `PATCH/DELETE /api/org/members/[id]` | OWNER, ADMIN | last-owner guard |
| `POST /api/org/invitations` | OWNER, ADMIN | rate limit 20 per organization per day; email via `src/lib/email.ts` |
| `POST /api/org/invitations/accept` | the invited email, signed in or signing up | token checked by hash; expires in 7 days |
| `POST /api/org/switch` | member | sets `activeOrgId` |
| Web: `/dashboard/team` | members | list, invite, roles, scopes |
| Web: org switcher in the dashboard header | users with 2+ memberships | |
| Mobile: account → team (read-only list in phase 1); org switcher in account tab | | `api-types.ts` gains `OrgDTO` |

Notifications: an event that today goes to "the supplier" (`notifyUsers()` in `src/lib/push.ts`, `sendOrderAlertToSupplier`) goes to the organization's `salesContactUserId`, plus every member with SELL who has notifications on. Buyer events go to the actor and the members with BUY.

## 7. Migration (Postgres, reversible in steps)

1. **Migration A (additive):** create `Organization`, `Membership`, `Invitation`. Add the nullable owner columns and `User.activeOrgId`.
2. **Backfill script** (`prisma/backfill-organizations.mjs`, idempotent, run once from the runbook): for each user, create a PERSONAL organization named after `SupplierProfile.businessName` or `User.name`, with an OWNER membership and all scopes, then set `activeOrgId`. Copy `SupplierProfile.approved` to `isSupplier` and `supplierApprovedAt`, and set `buyerApprovedAt` to the backfill time for every organization (grandfathered, §4). Fill every owner column from its actor column's personal organization.
3. **Code switch:** routes move to `org.ts`. Writes set both the actor column and the owner column.
4. **Migration B:** make the owner columns `NOT NULL`, swap the unique constraints in §3, and add the indexes.
5. Converting a PERSONAL organization to COMPANY is just renaming it and inviting people. No data moves.
6. **Supplier becomes an organization property** (decided 2026-12-08). After phase 2, "is this a supplier?" is answered only by `Organization.isSupplier` and `supplierApprovedAt`, never by `User.role`.
   - `User.role` keeps only `WELDER` and `ADMIN` as meaningful values. `CUSTOMER` and `SUPPLIER` stop being read by any route.
   - Migration C, after phase 2, rewrites `CUSTOMER` and `SUPPLIER` to a neutral `MEMBER`.
   - Every check of `role === "SUPPLIER"` moves to `requireScope(me, "SELL")`. There is a grep gate in CI: no `"SUPPLIER"` role literal outside the migration.
   - `SupplierProfile` folds into `Organization` (business name, description, website, logo) and is dropped in migration C.
   - Sign-up stops asking "customer or supplier?" and asks "what does your company want to do: buy, sell, or both?", which is the approval application from §4. Welder sign-up is unchanged.
   - Mobile: `api-types.ts` replaces `role: "SUPPLIER"` checks with `org.canSell`. The app ships the new check before migration C runs. Until then both are sent.

Rollback: until migration B, the old code still works, because the actor columns were never touched.

## 8. Phases

| Phase | Scope | Size |
|---|---|---|
| 1. Suppliers | org model, backfill, team screen, invitations, SELL scope on products, received order lines, quotes and inventory import; FINANCE on payouts | M–L |
| 2. Buyers | BUY scope on checkout, orders and requests; shared order history; org switcher in mobile | M |
| 3. Company settings | billing identity on invoices, saved shipping addresses (`OrgAddress` model), default currency, sales contact; HubWeld Production's sales settings (net-N terms, time away) if still wanted | M |

## 9. Acceptance criteria

1. After the backfill, every existing user can do everything they could before, and nothing else (authorization test matrix green).
2. A supplier OWNER invites a colleague, who accepts by email and can then edit the organization's products and quote on requests, but cannot see payouts without FINANCE.
3. A removed member loses access immediately, on web and mobile (the next request returns 404).
4. A user in two organizations sees only the acting organization's orders, products and requests, and switching changes them.
5. The last OWNER cannot leave, be demoted or be removed.
6. Welders and customers who never invite anyone see no change in the UI.

## 10. Open questions for Farjad

1. ~~Supplier as a user role or an organization property?~~ Decided 2026-12-08: organization property (§7 step 6). `User.role` keeps WELDER and ADMIN only.
2. ~~Approval to buy?~~ Decided 2026-12-08: both buying and selling need approval (§4). Existing accounts are grandfathered.
