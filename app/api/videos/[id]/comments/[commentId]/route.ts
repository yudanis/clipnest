import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { deleteComment } from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; commentId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id, commentId } = await params;
  const deleted = deleteComment(id, commentId, user.id);
  if (!deleted) return jsonError("Comment not found.", 404);
  return NextResponse.json({ ok: true });
}
