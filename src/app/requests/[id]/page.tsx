import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { BadgeCheck, CalendarClock, MapPin, Truck } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { defaultShipFor } from "@/lib/org-addresses";
import { actingOrg } from "@/lib/org";
import { isBlockedBetween } from "@/lib/blocks";
import { formatAmount, formatCents, formatDollars } from "@/lib/money";
import { asCurrency } from "@/lib/currency";
import { feeRates } from "@/lib/commission";
import {
  canEdit as canEditRequest,
  completedOrderCounts,
  requestForViewer,
  requestInclude,
  supplierMayQuote,
  viewerFor,
} from "@/lib/requests";
import { closesIn, enumLabel, STATUS_STYLE } from "../format";
import { formatDate } from "@/lib/i18n/translate";
import { getLocale, getT } from "@/lib/i18n/server";
import { requestDetail } from "@/lib/i18n/messages/requests-detail";
import QuoteForm from "./QuoteForm";
import AwardButton from "./AwardButton";
import QuoteThread from "./QuoteThread";
import RequestActions from "./RequestActions";
import { DeclineForm, OpenToAllButton } from "./InviteActions";
import { markInviteViewed } from "@/lib/sourcing";

export const dynamic = "force-dynamic";

export default async function RequestPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect(`/login?callbackUrl=/requests/${params.id}`);
  const locale = await getLocale();
  const t = await getT(requestDetail, locale);
  const date = (iso: string) => formatDate(iso, locale, { month: "short", day: "numeric", year: "numeric" });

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

  // The company's default address, else its last order's, else the request's city.
  const shipDefaults = await defaultShipFor(prisma, isBuyer ? org.orgId : null, {
    city: view.shipCity,
    region: view.shipRegion,
    country: view.shipCountry,
  });

  const comparable = view.quotes.filter((q) => q.status !== "WITHDRAWN");
  const cheapest = comparable.length > 1 ? Math.min(...comparable.map((q) => q.totalCents)) : null;

  return (
    <div className="grid gap-6 py-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0 space-y-6">
        <header className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <Link href={owner ? "/dashboard/requests" : "/requests"} className="text-sm text-slate-500 hover:text-slate-900">
                {owner ? t("backMine") : t("backBoard")}
              </Link>
              <div className="mt-1 font-mono text-xs uppercase tracking-wider text-slate-500">{view.number}</div>
              <h1 className="text-3xl font-black tracking-tight">{view.title}</h1>
              <p className="mt-1 text-sm text-slate-500">{t("postedBy", { date: date(view.createdAt), name: view.buyerName })}</p>
            </div>
            <span className={`badge ${STATUS_STYLE[view.status]}`}>{enumLabel("status", view.status, locale)}</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
            <span className="inline-flex items-center gap-1.5"><MapPin size={14} /> {[view.shipCity, view.shipRegion, view.shipCountry].filter(Boolean).join(", ")}</span>
            <span className="inline-flex items-center gap-1.5"><Truck size={14} /> {enumLabel("incoterm", view.incoterm, locale)}</span>
            <span className="inline-flex items-center gap-1.5"><CalendarClock size={14} /> {open ? `${closesIn(view.closesAt, undefined, locale)} · ${date(view.closesAt)}` : t("closedOn", { date: date(view.closesAt) })}</span>
            {view.neededBy && <span>{t("neededBy", { date: date(view.neededBy) })}</span>}
            {view.targetPriceDollars !== null && <span className="font-semibold text-slate-900">{t("target", { price: formatDollars(view.targetPriceDollars) })}</span>}
          </div>
          {view.description && <p className="mt-4 whitespace-pre-line text-slate-700">{view.description}</p>}
          {view.photos.length > 0 && (
            <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
              {view.photos.map((url) => (
                <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="aspect-square overflow-hidden rounded-sm border border-slate-200 bg-slate-100">
                  <img loading="lazy" src={url} alt={t("buyerPhoto")} className="h-full w-full object-cover" />
                </a>
              ))}
            </div>
          )}
        </header>

        {owner && view.invites.length > 0 && (
          <section className="card">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-bold">{t("invitedSuppliers")}</h2>
                <p className="text-sm text-slate-600">
                  {t("invitedCount", { n: view.invites.length })}
                  {(["QUOTED", "DECLINED", "VIEWED", "INVITED"] as const).map((st) => {
                    const n = view.invites.filter((i) => i.status === st).length;
                    return n ? ` · ${t("statusCount", { label: enumLabel("invite", st, locale), n })}` : "";
                  })}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {view.openToAll
                    ? t("openToEvery")
                    : view.openToAllAfter
                      ? t("invitedUntil", { date: date(view.openToAllAfter) })
                      : t("invitedOnly")}
                </p>
              </div>
              {isBuyer && open && !view.openToAll && <OpenToAllButton requestId={view.id} />}
            </div>
            <ul className="divide-y divide-slate-100 text-sm">
              {view.invites.map((i) => (
                <li key={i.orgId} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <span className="font-semibold text-slate-900">{i.name}</span>
                  <span className={i.status === "DECLINED" ? "text-slate-500" : i.status === "QUOTED" ? "font-semibold text-green-700" : "text-slate-600"}>
                    {enumLabel("invite", i.status, locale)}
                    {i.status === "DECLINED" && i.declineReason && ` · ${enumLabel("decline", i.declineReason, locale)}`}
                    {i.status === "DECLINED" && i.declineNote && `: ${i.declineNote}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {isSupplier && view.viewer.invited && !myQuote && (
          <section className="card border-brand/30">
            <h2 className="font-bold">{t("youWereInvited")}</h2>
            {view.invites[0]?.status === "DECLINED" ? (
              <p className="mt-1 text-sm text-slate-600">
                {t("youDeclined", { reason: view.invites[0].declineReason ? enumLabel("decline", view.invites[0].declineReason, locale) : t("noReason") })}
              </p>
            ) : (
              <>
                <p className="mt-1 mb-3 text-sm text-slate-600">{t("quoteOrDecline")}</p>
                {open && mayQuote && <DeclineForm requestId={view.id} />}
              </>
            )}
          </section>
        )}

        <section className="card">
          <h2 className="mb-3 font-bold">{t("items")}</h2>
          <ul className="divide-y divide-slate-100">
            {view.items.map((it) => (
              <li key={it.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm">
                <div>
                  <div className="font-semibold text-slate-900">{it.description}</div>
                  <div className="text-xs text-slate-500">
                    {[it.brand, it.partNumber].filter(Boolean).join(" · ") || t("anyBrand")} · {t("accepts", { list: it.conditions.map((c) => enumLabel("cond", c, locale)).join(locale === "fa" ? "، " : ", ") })}
                  </div>
                </div>
                <div className="font-mono font-semibold">× {it.quantity}</div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">{view.acceptSubstitute ? t("substitutesOk") : t("exactOnly")}</p>
        </section>

        {owner && (
          <section className="card">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-bold">{t("quotesN", { n: comparable.length })}</h2>
              <div className="flex flex-wrap items-baseline gap-3">
                {comparable.length > 0 && !isAdmin && view.status !== "AWARDED" && (
                  <span className="text-xs text-slate-500">{t("namesHidden")}</span>
                )}
                {comparable.length > 0 && (
                  <Link href={`/requests/${view.id}/compare`} className="text-sm font-semibold text-brand hover:underline">
                    {awardable ? t("compareAward") : t("compareLine")}
                  </Link>
                )}
              </div>
            </div>
            {comparable.length === 0 ? (
              <p className="text-sm text-slate-500">{open ? t("noQuotesOpen") : t("noQuotesClosed")}</p>
            ) : (
              <div className="-mx-6 overflow-x-auto px-6">
                <table className="w-full min-w-[560px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-start align-bottom">
                      <th className="py-2 pe-3 font-semibold text-slate-500">{t("colItem")}</th>
                      {comparable.map((q) => (
                        <th key={q.id} className={`px-3 py-2 ${q.status === "ACCEPTED" ? "bg-green-600/5" : ""}`}>
                          <div className="font-bold text-slate-900">{q.label}</div>
                          <div className="flex items-center gap-1 text-xs font-normal text-slate-500">
                            {q.verified && <BadgeCheck size={12} className="text-green-700" />}
                            {q.verified ? t("verified") : t("unverified")} · {t("ordersN", { n: q.completedOrders })}
                          </div>
                          {q.status !== "SUBMITTED" && <div className="text-xs font-semibold text-slate-600">{enumLabel("quoteStatus", q.status, locale)}</div>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {view.items.map((it) => (
                      <tr key={it.id} className="border-b border-slate-100 align-top">
                        <td className="py-2 pe-3 text-slate-700">{it.quantity} × {it.description}</td>
                        {comparable.map((q) => {
                          const l = q.lines.find((x) => x.requestItemId === it.id);
                          return (
                            <td key={q.id} className={`px-3 py-2 ${q.status === "ACCEPTED" ? "bg-green-600/5" : ""}`}>
                              {l ? (
                                <>
                                  <div className="font-mono">{formatAmount(l.unitPriceCents * l.quantity, asCurrency(q.currency))}</div>
                                  <div className="text-xs text-slate-500">
                                    {l.quantity < it.quantity && <span className="font-semibold text-amber-700">{t("partialQty", { q: l.quantity, total: it.quantity })} · </span>}
                                    {t("each", { price: formatAmount(l.unitPriceCents, asCurrency(q.currency)) })} · {enumLabel("cond", l.condition, locale)}
                                  </div>
                                  {l.isSubstitute && <div className="text-xs font-semibold text-amber-700">{t("substitute", { part: [l.brand, l.partNumber].filter(Boolean).join(" ") })}</div>}
                                </>
                              ) : (
                                <span className="text-slate-400" title={t("notQuoted")}>—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    <Row label={t("freight")} quotes={comparable} value={(q) => formatAmount(q.shippingCents, asCurrency(q.currency))} />
                    <Row
                      label={t("totalBeforeTax")}
                      quotes={comparable}
                      strong
                      value={(q) => (
                        <>
                          {formatAmount(q.totalCents, asCurrency(q.currency))} {q.currency}
                          {q.currency !== "CAD" && <div className="text-xs font-normal text-slate-500">≈ {formatCents(q.totalCents, "CAD", asCurrency(q.currency))} CAD</div>}
                          {cheapest === q.totalCents && <span className="ms-1 badge bg-green-600/15 text-green-700">{t("lowest")}</span>}
                        </>
                      )}
                    />
                    <Row label={t("leadTime")} quotes={comparable} value={(q) => t("days", { n: q.leadTimeDays })} />
                    <Row label={t("validUntil")} quotes={comparable} value={(q) => date(q.validUntil)} />
                    <Row label={t("note")} quotes={comparable} value={(q) => <span className="text-xs text-slate-600">{q.note || "—"}</span>} />
                    {awardable && (
                      <tr>
                        <td />
                        {comparable.map((q) => (
                          <td key={q.id} className="px-3 pt-3">
                            {view.status === "PARTIALLY_AWARDED" ? null : q.status === "SUBMITTED" && new Date(q.validUntil) > new Date() && !org.buyerApproved && !isAdmin ? (
                              <span className="text-xs text-slate-500">{t("awaitingBuy")}</span>
                            ) : q.status === "SUBMITTED" && new Date(q.validUntil) > new Date() ? (
                              <AwardButton requestId={view.id} quoteId={q.id} label={q.label} goodsCents={q.subtotalCents} freightCents={q.shippingCents} currency={q.currency} defaults={shipDefaults} />
                            ) : q.status === "SUBMITTED" ? (
                              <span className="text-xs text-slate-500">{t("expired")}</span>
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
                          {t("revisionInfo", { n: q.revision })}{" "}
                          {q.revisions.map((v) => t("revShort", { n: v.revision, total: formatAmount(v.totalCents, asCurrency(q.currency)), days: v.leadTimeDays })).join(" · ")}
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
                {t("viewOrder")}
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
                {t("buyerAskedRevision")}
              </p>
            )}
            <QuoteThread requestId={view.id} quoteId={myQuote.id} label={t("theBuyer")} count={myQuote.messageCount} />
          </section>
        )}
        {isSupplier && open && !mayQuote && (
          <div className="rounded-sm border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {t("awaitingVerification")}
          </div>
        )}
        {isSupplier && !open && myQuote && (
          <section className="card text-sm">
            <h2 className="font-bold">{t("yourQuote")}</h2>
            <p className="mt-1 text-slate-600">
              {t("beforeTax", { amount: `${formatAmount(myQuote.totalCents, asCurrency(myQuote.currency))} ${myQuote.currency}` })} · {enumLabel("quoteStatus", myQuote.status, locale)}
              {myQuote.status === "SUBMITTED" && view.status === "CLOSED" && ` · ${t("buyerComparing")}`}
            </p>
            {myQuote.status === "ACCEPTED" && view.orderId && (
              <Link href="/dashboard/supplier/orders" className="mt-2 inline-block font-semibold text-brand hover:underline">{t("fulfil")}</Link>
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
          <h2 className="mb-2 font-bold text-slate-900">{t("howItWorks")}</h2>
          <ol className="list-decimal space-y-1 ps-4">
            <li>{t("how1")}</li>
            <li>{owner ? t("how2Owner") : t("how2Other")}</li>
            <li>{t("how3")}</li>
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
      <td className={`py-2 pe-3 ${strong ? "font-bold text-slate-900" : "text-slate-500"}`}>{label}</td>
      {quotes.map((q) => (
        <td key={q.id} className={`px-3 py-2 ${strong ? "font-mono font-bold" : ""} ${q.status === "ACCEPTED" ? "bg-green-600/5" : ""}`}>
          {value(q)}
        </td>
      ))}
    </tr>
  );
}
