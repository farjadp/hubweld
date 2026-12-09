const STYLE: Record<string, string> = {
  ON_HOLD: "bg-amber-600/15 text-amber-700",
  DUE: "bg-blue-600/15 text-blue-700",
  PAID: "bg-green-600/15 text-green-700",
  CANCELLED: "bg-slate-100 text-slate-500",
};

const LABEL: Record<string, string> = {
  ON_HOLD: "On hold",
  DUE: "Due",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

/** Why a payout is where it is, in words a supplier understands. */
export const PAYOUT_STATUS_HELP: Record<string, string> = {
  ON_HOLD: "Released once the buyer has paid and the goods have arrived.",
  DUE: "Ready to be sent.",
  PAID: "Sent.",
  CANCELLED: "The order or these lines were cancelled.",
};

export default function PayoutBadge({ status }: { status: string }) {
  return <span className={`badge ${STYLE[status] ?? "bg-slate-100 text-slate-600"}`}>{LABEL[status] ?? status}</span>;
}
