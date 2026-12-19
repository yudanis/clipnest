import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/api-utils";
import { deleteComment } from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; commentId: string }> },
) {
  const { id, commentId } = await params;
  const deleted = deleteComment(id, commentId);
  if (!deleted) return jsonError("Comment not found.", 404);
  return NextResponse.json({ ok: true });
}
