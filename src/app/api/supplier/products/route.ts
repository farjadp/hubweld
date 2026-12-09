import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, sellProblem } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { toProductSummary } from "@/lib/api-dto";
import type { ProductSummary } from "@/lib/api-types";

export const dynamic = "force-dynamic";

/** Every product the acting supplier organization lists, drafts and archived included. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const org = await actingOrg(me);
  const denied = sellProblem(org);
  if (denied && me.role !== "ADMIN") return denied;

  // Every product of the acting organization, whoever on the team listed it.
  const products = await prisma.product.findMany({ where: { organizationId: org.orgId }, orderBy: { updatedAt: "desc" } });
  const body: (ProductSummary & { status: string })[] = products.map((p) => ({ ...toProductSummary(p), status: p.status }));
  return NextResponse.json(body);
}
