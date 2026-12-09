import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyerOrgIdFor, buyProblem, canSell, scopeMissing } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { contains } from "@/lib/search";
import { hiddenUserIds } from "@/lib/blocks";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { RequestError, canPostRequest, closingTimeProblem, effectiveStatus, requestInput, requestNumber, visibilityProblem, visibleToSupplier } from "@/lib/requests";
import { createSourcingRequest, notifyInvited } from "@/lib/sourcing";

export const dynamic = "force-dynamic";

const PAGE = 20;

/**
 * GET — the board.
 *   ?mine=1   the caller's own requests (any status)
 *   otherwise open requests a supplier can quote, closing soonest first,
 *             minus anyone the caller has blocked or is blocked by.
 * Filters: q (title, items, part numbers), region, closingSoon=1 (next 48 h),
 * cursor (the last id of the previous page).
 */
export async function GET(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const url = new URL(req.url);
  const mine = url.searchParams.get("mine") === "1";
  const q = url.searchParams.get("q")?.trim() ?? "";
  const region = url.searchParams.get("region")?.trim() ?? "";
  const closingSoon = url.searchParams.get("closingSoon") === "1";
  const cursor = url.searchParams.get("cursor");
  const now = new Date();

  const org = await actingOrg(me);
  if (!mine && !canSell(org) && me.role !== "ADMIN") {
    return NextResponse.json({ error: "The Request Board is for suppliers. Your own requests are under ?mine=1." }, { status: 403 });
  }

  const buyerOrgId = buyerOrgIdFor(org);
  if (mine && !buyerOrgId) return scopeMissing("BUY");

  const hidden = mine ? [] : await hiddenUserIds(me.id);
  const where = mine
    ? { buyerOrgId: buyerOrgId! }
    : {
        status: "OPEN",
        closesAt: closingSoon ? { gt: now, lte: new Date(now.getTime() + 48 * 3_600_000) } : { gt: now },
        buyerId: { notIn: [me.id, ...hidden] },
        NOT: { buyerOrgId: org.orgId },
        ...(region ? { shipRegion: contains(region) } : {}),
        AND: [
          // Invited requests only reach the invited until they open to all.
          visibleToSupplier(org.orgId, now),
          ...(q
            ? [
                {
                  OR: [
                    { title: contains(q) },
                    { number: contains(q) },
                    { items: { some: { OR: [{ description: contains(q) }, { partNumber: contains(q) }, { brand: contains(q) }] } } },
                  ],
                },
              ]
            : []),
        ],
      };

  const rows = await prisma.request.findMany({
    where,
    orderBy: mine ? [{ createdAt: "desc" }, { id: "asc" }] : [{ closesAt: "asc" }, { id: "asc" }],
    take: PAGE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      _count: { select: { items: true } },
      quotes: { where: { status: { not: "WITHDRAWN" } }, select: { supplierId: true, supplierOrgId: true, status: true } },
      invites: { where: { supplierOrgId: org.orgId }, select: { status: true } },
    },
  });

  const page = rows.slice(0, PAGE);
  return NextResponse.json({
    requests: page.map((r) => ({
      id: r.id,
      number: requestNumber(r),
      title: r.title,
      visibility: r.visibility,
      // This supplier was invited (and how it answered), not just browsing.
      invite: mine ? undefined : r.invites[0]?.status ?? null,
      shipCity: r.shipCity,
      shipRegion: r.shipRegion,
      itemCount: r._count.items,
      closesAt: r.closesAt.toISOString(),
      status: effectiveStatus(r, now),
      // Suppliers see whether they quoted, not how many others did.
      quoteCount: mine ? r.quotes.length : undefined,
      quotedByMe: r.quotes.some((x) => x.supplierOrgId === org.orgId),
    })),
    nextCursor: rows.length > PAGE ? page[page.length - 1].id : null,
  });
}

/** POST — post a request. */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canPostRequest(me.role)) return NextResponse.json({ error: "Welders cannot post part requests." }, { status: 403 });

  const buyerOrg = await actingOrg(me);
  const denied = buyProblem(buyerOrg);
  if (denied) return denied;

  const parsed = requestInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.errors[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const d = parsed.data;
  const problem = closingTimeProblem(d.closesAt);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const limited = await consume(`request:${buyerOrg.orgId}`, LIMITS.requestCreate);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });

  const visibility = visibilityProblem(d);
  if (visibility) return NextResponse.json({ error: visibility }, { status: 400 });

  let created;
  try {
    created = await prisma.$transaction((tx) =>
      createSourcingRequest(tx, {
        buyerId: me.id,
        buyerOrgId: buyerOrg.orgId,
        data: d,
        visibility: d.visibility,
        invites: d.invites,
        openToAllAfter: d.openToAllAfter ?? null,
        origin: "FORM",
      })
    );
  } catch (e) {
    if (e instanceof RequestError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  await notifyInvited(created, d.invites);
  return NextResponse.json({ id: created.id, number: created.number });
}
