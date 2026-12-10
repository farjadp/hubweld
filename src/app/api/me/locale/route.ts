import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { isLocale } from "@/lib/i18n/config";

export const dynamic = "force-dynamic";

/**
 * Saves the signed-in user's language so emails and notifications sent to
 * them (often triggered by someone else) use it. The web switcher calls this
 * alongside setting its cookie.
 */
export async function PUT(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const locale = body?.locale;
  if (!isLocale(locale)) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await prisma.user.update({ where: { id: me.id }, data: { locale } });
  return NextResponse.json({ locale });
}
