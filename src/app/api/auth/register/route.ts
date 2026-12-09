import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { syncSupplierOrg } from "@/lib/org";
import { opsAddress, sendMailSafe } from "@/lib/email";
import { SITE_URL } from "@/lib/site";
import { button, escapeHtml, layout } from "@/lib/email-templates";
import { getLocale } from "@/lib/i18n/server";
import { consume, clientIp, LIMITS, tooManyMessage } from "@/lib/rate-limit";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(2),
  role: z.enum(["CUSTOMER", "WELDER", "SUPPLIER"]),
  city: z.string().optional(),
  businessName: z.string().optional(),
  // The company's application to buy or sell (docs/specs/organizations.md §4).
  country: z.string().trim().max(2).optional(),
  taxNumber: z.string().trim().max(60).optional(),
  // The Terms forbid objectionable content and abuse; the stores require users
  // to agree to them before they can post anything.
  acceptTerms: z.literal(true, { errorMap: () => ({ message: "Agree to the Terms of Service to create an account." }) }),
});

export async function POST(req: Request) {
  const limited = await consume(`register:${clientIp(req)}`, LIMITS.register);
  if (!limited.ok) {
    return NextResponse.json(
      { error: tooManyMessage(limited.retryAfterSec) },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } }
    );
  }
  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const terms = parsed.error.flatten().fieldErrors.acceptTerms?.[0];
    return NextResponse.json({ error: terms ?? "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  }
  const { email, password, name, role, city, businessName, country, taxNumber } = parsed.data;
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) return NextResponse.json({ error: "Email already registered" }, { status: 409 });
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      email, passwordHash, name, role, city,
      termsAcceptedAt: new Date(),
      locale: getLocale(),
      welderProfile: role === "WELDER" ? { create: {} } : undefined,
      supplierProfile: role === "SUPPLIER" ? { create: { businessName: businessName || name } } : undefined,
    },
  });
  // Every account starts with its own organization; a supplier's is a supplier organization.
  await syncSupplierOrg(user.id);
  if (role !== "WELDER") {
    const org = await prisma.organization.update({
      where: { personalUserId: user.id },
      data: { legalName: businessName?.trim() || "", country: (country ?? "").toUpperCase(), taxNumber: taxNumber ?? "" },
      select: { id: true, name: true, isSupplier: true, buyerApprovedAt: true, supplierApprovedAt: true },
    });
    const waiting = [!org.buyerApprovedAt && "buy", org.isSupplier && !org.supplierApprovedAt && "sell"].filter(Boolean);
    if (waiting.length) {
      await sendMailSafe({
        to: opsAddress(),
        subject: `New company to review: ${org.name}`,
        text: `${org.name} (${email}) applied to ${waiting.join(" and ")} on HubWeld. Review it: ${SITE_URL}/admin/organizations`,
        html: layout({
          preheader: `${org.name} applied to ${waiting.join(" and ")}`,
          heading: "New company to review",
          body: `<p style="margin:0 0 12px 0;">${escapeHtml(org.name)} (${escapeHtml(email)}) applied to ${waiting.join(" and ")} on HubWeld.</p>${button(`${SITE_URL}/admin/organizations`, "Review it")}`,
        }),
      });
    }
  }
  return NextResponse.json({ id: user.id });
}
