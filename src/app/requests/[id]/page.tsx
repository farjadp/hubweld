import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { BadgeCheck, CalendarClock, MapPin, Truck } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg } from "@/lib/org";
import { isBlockedBetween } from "@/lib/blocks";
import { formatAmount, formatCents, formatDollars } from "@/lib/money";
import { asCurrency } from "@/lib/currency";
import { feeRates } from "@/lib/commission";
import {
  CONDITION_LABEL,
  DECLINE_REASON_LABEL,
  INCOTERM_LABEL,
  INVITE_STATUS_LABEL,
  canEdit as canEditRequest,
  completedOrderCounts,
  requestForViewer,
  requestInclude,
  supplierMayQuote,
  viewerFor,
} from "@/lib/requests";
import { closesIn, QUOTE_STATUS_LABEL, STATUS_LABEL, STATUS_STYLE } from "../format";
import QuoteForm from "./QuoteForm";
import AwardButton from "./AwardButton";
import QuoteThread from "./QuoteThread";
import RequestActions from "./RequestActions";
import { DeclineForm, OpenToAllButton } from "./InviteActions";
import { markInviteViewed } from "@/lib/sourcing";

export const dynamic = "force-dynamic";

const date = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });

export default async function RequestPage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect(`/login?callbackUrl=/requests/${params.id}`);

  const r = await prisma.request.findUnique({ where: { id: params.id }, include: requestInclude });
  if (!r) notFound();
  const blocked = me.id !== r.buyerId && (await isBlockedBetween(me.id, r.buyerId));
  const counts = await completedOrderCounts(prisma, r.quotes.map((q) => q.supplierId));
  const org = await actingOrg(me);
  const view = requestForViewer(r, viewerFor(me, org), { blocked, completedOrders: counts });
  if (!view) notFound();
  if (view.viewer.invited) await markInviteViewed(r.id, org.orgId);

  const { isBuyer, isAdmin, isSupplier, myQuoteId } = view.viewer;
  const owner = isBuyer || isAdmin;
  // A partly awarded request takes quotes on its open lines until the close.
  const open = view.status === "OPEN" || (view.status === "PARTIALLY_AWARDED" && new Date(view.closesAt) > new Date());
  const awardable = view.status === "OPEN" || view.status === "CLOSED" || view.status === "PARTIALLY_AWARDED";
  const myQuote = view.quotes.find((q) => q.id === myQuoteId) ?? null;
  const myRaw = r.quotes.find((q) => q.id === myQuoteId) ?? null;

  const mayQuote = isSupplier && supplierMayQuote(org);

  const lastOrder = isBuyer
    ? await prisma.order.findFirst({ where: { buyerOrgId: org.orgId }, orderBy: { createdAt: "desc" } })
    : null;
  const shipDefaults = {
    name: lastOrder?.shipName ?? "",
    company: lastOrder?.shipCompany ?? "",
    address: lastOrder?.shipAddress ?? "",
    city: lastOrder?.shipCity ?? view.shipCity,
    region: lastOrder?.shipRegion ?? view.shipRegion,
    postal: lastOrder?.shipPostal ?? "",
    country: lastOrder?.shipCountry ?? view.shipCountry,
    phone: lastOrder?.shipPhone ?? "",
  };

  const comparable = view.quotes.filter((q) => q.status !== "WITHDRAWN");
  const cheapest = comparable.length > 1 ? Math.min(...comparable.map((q) => q.totalCents)) : null;

  return (
    <div className="grid gap-6 py-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0 space-y-6">
        <header className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <Link href={owner ? "/dashboard/requests" : "/requests"} className="text-sm text-slate-500 hover:text-slate-900">
                ← {owner ? "My requests" : "Request Board"}
              </Link>
              <div className="mt-1 font-mono text-xs uppercase tracking-wider text-slate-500">{view.number}</div>
              <h1 className="text-3xl font-black tracking-tight">{view.title}</h1>
              <p className="mt-1 text-sm text-slate-500">Posted {date(view.createdAt)} by {view.buyerName}</p>
            </div>
            <span className={`badge ${STATUS_STYLE[view.status]}`}>{STATUS_LABEL[view.status]}</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
            <span className="inline-flex items-center gap-1.5"><MapPin size={14} /> {[view.shipCity, view.shipRegion, view.shipCountry].filter(Boolean).join(", ")}</span>
            <span className="inline-flex items-center gap-1.5"><Truck size={14} /> {INCOTERM_LABEL[view.incoterm as keyof typeof INCOTERM_LABEL] ?? view.incoterm}</span>
            <span className="inline-flex items-center gap-1.5"><CalendarClock size={14} /> {open ? `${closesIn(view.closesAt)} · ${date(view.closesAt)}` : `Closed ${date(view.closesAt)}`}</span>
            {view.neededBy && <span>Needed by {date(view.neededBy)}</span>}
            {view.targetPriceDollars !== null && <span className="font-semibold text-slate-900">Target {formatDollars(view.targetPriceDollars)}</span>}
          </div>
          {view.description && <p className="mt-4 whitespace-pre-line text-slate-700">{view.description}</p>}
          {view.photos.length > 0 && (
            <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
              {view.photos.map((url) => (
                <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="aspect-square overflow-hidden rounded-sm border border-slate-200 bg-slate-100">
                  <img loading="lazy" src={url} alt="Photo from the buyer" className="h-full w-full object-cover" />
                </a>
              ))}
            </div>
          )}
        </header>

        {owner && view.invites.length > 0 && (
          <section className="card">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-bold">Invited suppliers</h2>
                <p className="text-sm text-slate-600">
                  {view.invites.length} invited
                  {(["QUOTED", "DECLINED", "VIEWED", "INVITED"] as const).map((st) => {
                    const n = view.invites.filter((i) => i.status === st).length;
                    return n ? ` · ${n} ${INVITE_STATUS_LABEL[st].toLowerCase()}` : "";
                  })}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {view.openToAll
                    ? "Open to every verified supplier."
                    : view.openToAllAfter
                      ? `Only invited suppliers can see it until ${date(view.openToAllAfter)}, then every verified supplier can quote.`
                      : "Only invited suppliers can see it."}
                </p>
              </div>
              {isBuyer && open && !view.openToAll && <OpenToAllButton requestId={view.id} />}
            </div>
            <ul className="divide-y divide-slate-100 text-sm">
              {view.invites.map((i) => (
                <li key={i.orgId} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <span className="font-semibold text-slate-900">{i.name}</span>
                  <span className={i.status === "DECLINED" ? "text-slate-500" : i.status === "QUOTED" ? "font-semibold text-green-700" : "text-slate-600"}>
                    {INVITE_STATUS_LABEL[i.status as keyof typeof INVITE_STATUS_LABEL] ?? i.status}
                    {i.status === "DECLINED" && i.declineReason && ` — ${DECLINE_REASON_LABEL[i.declineReason as keyof typeof DECLINE_REASON_LABEL] ?? i.declineReason}`}
                    {i.status === "DECLINED" && i.declineNote && `: ${i.declineNote}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {isSupplier && view.viewer.invited && !myQuote && (
          <section className="card border-brand/30">
            <h2 className="font-bold">The buyer invited your company to quote</h2>
            {view.invites[0]?.status === "DECLINED" ? (
              <p className="mt-1 text-sm text-slate-600">
                You declined ({DECLINE_REASON_LABEL[view.invites[0].declineReason as keyof typeof DECLINE_REASON_LABEL] ?? "no reason"}). You can still quote below while the request is open.
              </p>
            ) : (
              <>
                <p className="mt-1 mb-3 text-sm text-slate-600">Quote below, or decline so the buyer can move on.</p>
                {open && mayQuote && <DeclineForm requestId={view.id} />}
              </>
            )}
          </section>
        )}

        <section className="card">
          <h2 className="mb-3 font-bold">Items</h2>
          <ul className="divide-y divide-slate-100">
            {view.items.map((it) => (
              <li key={it.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm">
                <div>
                  <div className="font-semibold text-slate-900">{it.description}</div>
                  <div className="text-xs text-slate-500">
                    {[it.brand, it.partNumber].filter(Boolean).join(" · ") || "Any brand"} · accepts {it.conditions.map((c) => CONDITION_LABEL[c].toLowerCase()).join(", ")}
                  </div>
                </div>
                <div className="font-mono font-semibold">× {it.quantity}</div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">{view.acceptSubstitute ? "Equivalent parts from another brand are accepted." : "Exact parts only, no substitutes."}</p>
        </section>

        {owner && (
          <section className="card">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-bold">Quotes ({comparable.length})</h2>
              <div className="flex flex-wrap items-baseline gap-3">
                {comparable.length > 0 && !isAdmin && view.status !== "AWARDED" && (
                  <span className="text-xs text-slate-500">Supplier names are shown once you accept a quote.</span>
                )}
                {comparable.length > 0 && (
                  <Link href={`/requests/${view.id}/compare`} className="text-sm font-semibold text-brand hover:underline">
                    {awardable ? "Compare and award by line →" : "Compare by line →"}
                  </Link>
                )}
              </div>
            </div>
            {comparable.length === 0 ? (
              <p className="text-sm text-slate-500">{open ? "No quotes yet. Suppliers are notified as the request goes up." : "No supplier quoted on this request."}</p>
            ) : (
              <div className="-mx-6 overflow-x-auto px-6">
                <table className="w-full min-w-[560px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left align-bottom">
                      <th className="py-2 pr-3 font-semibold text-slate-500">Item</th>
                      {comparable.map((q) => (
                        <th key={q.id} className={`px-3 py-2 ${q.status === "ACCEPTED" ? "bg-green-600/5" : ""}`}>
                          <div className="font-bold text-slate-900">{q.label}</div>
                          <div className="flex items-center gap-1 text-xs font-normal text-slate-500">
                            {q.verified && <BadgeCheck size={12} className="text-green-700" />}
                            {q.verified ? "Verified" : "Unverified"} · {q.completedOrders} order{q.completedOrders === 1 ? "" : "s"}
                          </div>
                          {q.status !== "SUBMITTED" && <div className="text-xs font-semibold text-slate-600">{QUOTE_STATUS_LABEL[q.status]}</div>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {view.items.map((it) => (
                      <tr key={it.id} className="border-b border-slate-100 align-top">
                        <td className="py-2 pr-3 text-slate-700">{it.quantity} × {it.description}</td>
                        {comparable.map((q) => {
                          const l = q.lines.find((x) => x.requestItemId === it.id);
                          return (
                            <td key={q.id} className={`px-3 py-2 ${q.status === "ACCEPTED" ? "bg-green-600/5" : ""}`}>
                              {l ? (
                                <>
                                  <div className="font-mono">{formatAmount(l.unitPriceCents * l.quantity, asCurrency(q.currency))}</div>
                                  <div className="text-xs text-slate-500">
                                    {l.quantity < it.quantity && <span className="font-semibold text-amber-700">{l.quantity} of {it.quantity} · </span>}
                                    {formatAmount(l.unitPriceCents, asCurrency(q.currency))} ea · {CONDITION_LABEL[l.condition as keyof typeof CONDITION_LABEL] ?? l.condition}
                                  </div>
                                  {l.isSubstitute && <div className="text-xs font-semibold text-amber-700">Substitute: {[l.brand, l.partNumber].filter(Boolean).join(" ")}</div>}
                                </>
                              ) : (
                                <span className="text-slate-400" title="Not quoted">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    <Row label="Freight" quotes={comparable} value={(q) => formatAmount(q.shippingCents, asCurrency(q.currency))} />
                    <Row
                      label="Total before tax"
                      quotes={comparable}
                      strong
                      value={(q) => (
                        <>
                          {formatAmount(q.totalCents, asCurrency(q.currency))} {q.currency}
                          {q.currency !== "CAD" && <div className="text-xs font-normal text-slate-500">≈ {formatCents(q.totalCents, "CAD", asCurrency(q.currency))} CAD</div>}
                          {cheapest === q.totalCents && <span className="ml-1 badge bg-green-600/15 text-green-700">Lowest</span>}
                        </>
                      )}
                    />
                    <Row label="Lead time" quotes={comparable} value={(q) => `${q.leadTimeDays} day${q.leadTimeDays === 1 ? "" : "s"}`} />
                    <Row label="Valid until" quotes={comparable} value={(q) => date(q.validUntil)} />
                    <Row label="Note" quotes={comparable} value={(q) => <span className="text-xs text-slate-600">{q.note || "—"}</span>} />
                    {awardable && (
                      <tr>
                        <td />
                        {comparable.map((q) => (
                          <td key={q.id} className="px-3 pt-3">
                            {view.status === "PARTIALLY_AWARDED" ? null : q.status === "SUBMITTED" && new Date(q.validUntil) > new Date() && !org.buyerApproved && !isAdmin ? (
                              <span className="text-xs text-slate-500">Your company is awaiting approval to buy</span>
                            ) : q.status === "SUBMITTED" && new Date(q.validUntil) > new Date() ? (
                              <AwardButton requestId={view.id} quoteId={q.id} label={q.label} goodsCents={q.subtotalCents} freightCents={q.shippingCents} currency={q.currency} defaults={shipDefaults} />
                            ) : q.status === "SUBMITTED" ? (
                              <span className="text-xs text-slate-500">Expired</span>
                            ) : null}
                          </td>
                        ))}
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {comparable.length > 0 && (
              <ul className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                {comparable.map((q) => (
                  <li key={q.id} className="space-y-1 text-sm">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-semibold">{q.label}</span>
                      {q.revision > 1 && (
                        <span className="text-xs text-slate-500">
                          Revision {q.revision} · earlier:{" "}
                          {q.revisions.map((v) => `rev ${v.revision} ${formatAmount(v.totalCents, asCurrency(q.currency))}, ${v.leadTimeDays} d`).join(" · ")}
                        </span>
                      )}
                    </div>
                    {isBuyer && (
                      <QuoteThread
                        requestId={view.id}
                        quoteId={q.id}
                        label={q.label}
                        count={q.messageCount}
                        canAskRevision={open && q.status === "SUBMITTED"}
                        revisionRequested={q.revisionRequested}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(view.status === "AWARDED" || view.status === "PARTIALLY_AWARDED") && view.orderId && (
              <Link href={isAdmin ? `/admin/orders/${view.orderId}` : `/orders/${view.orderId}`} className="mt-4 inline-block text-sm font-semibold text-brand hover:underline">
                View the order →
              </Link>
            )}
          </section>
        )}

        {isSupplier && open && mayQuote && (
          <QuoteForm
            requestId={view.id}
            items={view.items}
            acceptSubstitute={view.acceptSubstitute}
            closesAt={view.closesAt}
            commissionBps={feeRates().requestBps}
            existing={
              myRaw && myQuote && (myRaw.status === "SUBMITTED" || myRaw.status === "WITHDRAWN")
                ? { currency: myQuote.currency, shippingCents: myQuote.shippingCents, leadTimeDays: myQuote.leadTimeDays, validUntil: myQuote.validUntil, note: myQuote.note, status: myRaw.status, allowPartial: myQuote.allowPartial, lines: myQuote.lines }
                : myRaw && myRaw.status === "WITHDRAWN"
                  ? { currency: myRaw.currency, shippingCents: myRaw.shippingCents, leadTimeDays: myRaw.leadTimeDays, validUntil: myRaw.validUntil.toISOString(), note: myRaw.note, status: myRaw.status, lines: myRaw.lines }
                  : null
            }
          />
        )}
        {isSupplier && myQuote && (
          <section className="card space-y-2 text-sm">
            {myQuote.revisionRequested && (
              <p className="rounded-sm border border-amber-500/40 bg-amber-50 px-3 py-2 text-amber-900">
                The buyer asked you to revise this quote. Change it above and submit; they see the earlier version too.
              </p>
            )}
            <QuoteThread requestId={view.id} quoteId={myQuote.id} label="the buyer" count={myQuote.messageCount} />
          </section>
        )}
        {isSupplier && open && !mayQuote && (
          <div className="rounded-sm border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Your supplier profile is awaiting verification. You can quote as soon as HubWeld approves it.
          </div>
        )}
        {isSupplier && !open && myQuote && (
          <section className="card text-sm">
            <h2 className="font-bold">Your quote</h2>
            <p className="mt-1 text-slate-600">
              {formatAmount(myQuote.totalCents, asCurrency(myQuote.currency))} {myQuote.currency} before tax · {QUOTE_STATUS_LABEL[myQuote.status]}
              {myQuote.status === "SUBMITTED" && view.status === "CLOSED" && " — the buyer is comparing quotes."}
            </p>
            {myQuote.status === "ACCEPTED" && view.orderId && (
              <Link href="/dashboard/supplier/orders" className="mt-2 inline-block font-semibold text-brand hover:underline">Fulfil the order →</Link>
            )}
          </section>
        )}
      </div>

      <aside className="space-y-4">
        {owner && (
          <RequestActions
            requestId={view.id}
            canEdit={isBuyer && canEditRequest({ status: r.status, closesAt: r.closesAt }, view.quoteCount)}
            canExtend={isBuyer && open && !view.extended}
            canCancel={awardable}
          />
        )}
        <div className="card text-sm text-slate-600">
          <h2 className="mb-2 font-bold text-slate-900">How it works</h2>
          <ol className="list-decimal space-y-1 pl-4">
            <li>Verified suppliers send priced quotes until the closing date.</li>
            <li>{owner ? "You compare them" : "The buyer compares them"} side by side and accept{owner ? "" : "s"} one.</li>
            <li>That becomes an order. HubWeld invoices the buyer and pays the supplier once the goods arrive.</li>
          </ol>
        </div>
      </aside>
    </div>
  );
}

function Row<Q extends { id: string; status: string }>({
  label, quotes, value, strong,
}: {
  label: string;
  quotes: Q[];
  value: (q: Q) => React.ReactNode;
  strong?: boolean;
}) {
  return (
    <tr className="border-b border-slate-100 align-top">
      <td className={`py-2 pr-3 ${strong ? "font-bold text-slate-900" : "text-slate-500"}`}>{label}</td>
      {quotes.map((q) => (
        <td key={q.id} className={`px-3 py-2 ${strong ? "font-mono font-bold" : ""} ${q.status === "ACCEPTED" ? "bg-green-600/5" : ""}`}>
          {value(q)}
        </td>
      ))}
    </tr>
  );
}
