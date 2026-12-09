import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canPostRequest } from "@/lib/requests";
import RequestForm from "../RequestForm";
import { blankRequest } from "../form-values";

export const dynamic = "force-dynamic";

export default async function NewRequestPage() {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/requests/new");
  if (!canPostRequest(me.role)) redirect("/requests");

  // Start from where the buyer last shipped to.
  const last = await prisma.order.findFirst({ where: { buyerId: me.id }, orderBy: { createdAt: "desc" }, select: { shipCity: true, shipRegion: true } });
  const user = last ? null : await prisma.user.findUnique({ where: { id: me.id }, select: { city: true } });

  return (
    <div className="mx-auto max-w-3xl py-8">
      <h1 className="text-3xl font-black tracking-tight">Post a part request</h1>
      <p className="mb-6 mt-2 text-slate-600">
        Verified suppliers send you priced quotes. You compare them side by side and accept one; nothing is charged until then.
      </p>
      <RequestForm initial={blankRequest({ shipCity: last?.shipCity ?? user?.city ?? "", shipRegion: last?.shipRegion ?? "" })} />
    </div>
  );
}
