import { NextResponse } from "next/server";
import type { ImportBatch } from "@prisma/client";
import { getCurrentUser, type CurrentUser } from "@/lib/current-user";
import { actingOrg, sellProblem, type ActingOrg } from "@/lib/org";
import { prisma } from "@/lib/prisma";

type Ok = { me: CurrentUser; org: ActingOrg };

/** Signed in, acting for a supplier organization, holding SELL. */
export async function importActor(): Promise<Ok | { response: NextResponse }> {
  const me = await getCurrentUser();
  if (!me) return { response: NextResponse.json({ error: "Sign in required" }, { status: 401 }) };
  const org = await actingOrg(me);
  const denied = sellProblem(org);
  if (denied) return { response: denied };
  return { me, org };
}

/** A batch of the acting organization; anyone else gets 404. */
export async function importBatchFor(id: string): Promise<(Ok & { batch: ImportBatch }) | { response: NextResponse }> {
  const a = await importActor();
  if ("response" in a) return a;
  const batch = await prisma.importBatch.findUnique({ where: { id } });
  if (!batch || batch.organizationId !== a.org.orgId) return { response: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  return { ...a, batch };
}
