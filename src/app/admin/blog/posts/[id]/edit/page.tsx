import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Trash2 } from "lucide-react";
import PostEditor from "../../PostEditor";
import DeletePostButton from "./DeletePostButton";

export const dynamic = "force-dynamic";

export default async function EditPostPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  const me = session?.user;
  if (!me || me.role !== "ADMIN") redirect("/dashboard");

  const [post, cats, tags] = await Promise.all([
    prisma.post.findUnique({
      where: { id: params.id },
      include: { tags: { include: { tag: true } }, category: true },
    }),
    prisma.postCategory.findMany({ orderBy: { name: "asc" } }),
    prisma.postTag.findMany({ orderBy: { name: "asc" } }),
  ]);

  if (!post) notFound();

  return (
    <div>
      <div className="mb-7 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link href="/admin/blog" className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 transition-colors">
            <ArrowLeft className="rtl:-scale-x-100" size={15} />
          </Link>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900">Edit Post</h1>
            <p className="text-sm text-slate-500">{post.title}</p>
          </div>
        </div>
        <DeletePostButton id={post.id} />
      </div>
      <PostEditor categories={cats} allTags={tags} post={post} />
    </div>
  );
}
