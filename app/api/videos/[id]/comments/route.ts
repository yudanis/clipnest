import { NextResponse, type NextRequest } from "next/server";
import { jsonError, normalizeCommentBody } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { addComment, listComments } from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;
  const comments = listComments(id, user.id);
  if (comments === null) return jsonError("Recording not found.", 404);
  return NextResponse.json({ comments });
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Invalid request body.", 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonError("Invalid request body.", 400);
  }

  const input = payload as Record<string, unknown>;
  const body = normalizeCommentBody(input.body);
  if (!body) return jsonError("Write a comment before posting.", 400);

  let timestampMs: number | null = null;
  if (input.timestampMs !== null && input.timestampMs !== undefined) {
    const value = Number(input.timestampMs);
    if (!Number.isFinite(value) || value < 0) {
      return jsonError("Invalid comment timestamp.", 400);
    }
    timestampMs = Math.round(value);
  }

  const comment = addComment({
    videoId: id,
    userId: user.id,
    author: user.name,
    body,
    timestampMs,
  });
  if (!comment) return jsonError("Recording not found.", 404);

  return NextResponse.json({ comment }, { status: 201 });
}
