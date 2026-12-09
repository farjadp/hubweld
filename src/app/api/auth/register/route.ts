import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { syncSupplierOrg } from "@/lib/org";
import { opsAddress, sendMailSafe } from "@/lib/email";
import { SITE_URL } from "@/lib/site";
import { button, escapeHtml, layout } from "@/lib/email-templates";
import { getLocale } from "@/lib/i18n/server";
import { consume, clientIp, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { PASSWORD_MAX, PASSWORD_MIN, PASSWORD_MIN_MESSAGE } from "@/lib/password-policy";

const schema = z.object({
  email: z.string().trim().toLowerCase().max(254).email(),
  // max bounds bcrypt work; bcrypt only uses the first 72 bytes anyway.
  password: z.string().min(PASSWORD_MIN, PASSWORD_MIN_MESSAGE).max(PASSWORD_MAX),
  name: z.string().trim().min(2).max(120),
  role: z.enum(["CUSTOMER", "WELDER", "SUPPLIER"]),
  city: z.string().max(120).optional(),
  businessName: z.string().max(200).optional(),
  // The company's application to buy or sell (docs/specs/organizations.md §4).
  country: z.string().trim().max(2).optional(),
  taxNumber: z.string().trim().max(60).optional(),
  // The Terms forbid objectionable content and abuse; the stores require users
  // to agree to them before they can post anything.
  acceptTerms: z.literal(true, { error: "Agree to the Terms of Service to create an account." }),
});

export async function POST(req: Request) {
  try {
    // Admins create users and suppliers through this endpoint from /admin;
    // don't let that eat the per-IP sign-up budget.
    const session = await getServerSession(authOptions);
    if (session?.user.role !== "ADMIN") {
      const limited = await consume(`register:${clientIp(req)}`, LIMITS.register);
      if (!limited.ok) {
        return NextResponse.json(
          { error: tooManyMessage(limited.retryAfterSec) },
          { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } }
        );
      }
    }

    const body: unknown = await req.json().catch(() => null);
    if (body === null) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      // Surface the first human-readable message (the mobile app shows `error` as is).
      const fields = parsed.error.flatten().fieldErrors;
      const first = fields.acceptTerms?.[0] ?? fields.password?.[0];
      return NextResponse.json({ error: first ?? "Invalid input", details: parsed.error.flatten() }, { status: 400 });
    }
    const { email, password, name, role, city, businessName, country, taxNumber } = parsed.data;

    // Legacy rows may hold mixed-case emails; block case-only duplicates.
    // Parameterised tagged template — works on both SQLite (dev) and Postgres (prod).
    const exists = await prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "User" WHERE lower("email") = ${email} LIMIT 1`;
    if (exists.length > 0) return NextResponse.json({ error: "Email already registered" }, { status: 409 });

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email, passwordHash, name, role, city,
        termsAcceptedAt: new Date(),
        locale: await getLocale(),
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
  } catch (error: unknown) {
    console.error("[register] failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
