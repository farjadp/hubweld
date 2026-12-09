import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, forbidden } from "@/lib/admin-guard";
import { PAYOUT_METHODS } from "@/lib/payouts";

const schema = z
  .object({
    method: z.enum(PAYOUT_METHODS),
    reference: z.string().trim().min(1, "Enter the transfer reference so the payment can be traced.").max(200),
    paidAt: z.coerce.date(),
    notes: z.string().max(2000).default(""),
  })
  .refine((d) => d.paidAt.getTime() <= Date.now() + 86_400_000, { message: "Payment date is in the future." });

/**
 * Record that HubWeld paid a supplier.
 *
 * Normally only a DUE payout. Paying one still ON_HOLD (money or goods not
 * confirmed) is allowed for a trusted supplier, but needs a note saying why,
 * because it is money HubWeld may not get back.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await requireAdmin();
  if (!me) return forbidden();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return NextResponse.json({ error: first?.message ?? "Invalid input" }, { status: 400 });
  }
  const d = parsed.data;

  const payout = await prisma.supplierPayout.findUnique({ where: { id: params.id } });
  if (!payout) return NextResponse.json({ error: "Payout not found" }, { status: 404 });
  if (payout.status === "ON_HOLD" && !d.notes.trim()) {
    return NextResponse.json({ error: "This payout is still on hold. Add a note saying why it is being paid early." }, { status: 400 });
  }

  // Conditional on the status we checked, so two admins cannot both pay it.
  const { count } = await prisma.supplierPayout.updateMany({
    where: { id: payout.id, status: { in: ["DUE", "ON_HOLD"] } },
    data: {
      status: "PAID",
      paidAt: d.paidAt,
      method: d.method,
      reference: d.reference,
      notes: d.notes,
      recordedById: me.id,
    },
  });
  if (count === 0) {
    return NextResponse.json({ error: `This payout is already ${payout.status.toLowerCase().replace("_", " ")}.` }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
