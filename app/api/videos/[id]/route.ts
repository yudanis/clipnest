import { NextResponse, type NextRequest } from "next/server";
import { jsonError, normalizeDescription, normalizeTitle } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { deleteVideo, getVideo, listComments, updateVideo } from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;
  const video = getVideo(id, user.id);
  if (!video) return jsonError("Recording not found.", 404);
  return NextResponse.json({ video, comments: listComments(id, user.id) ?? [] });
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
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
  const changes: { title?: string; description?: string } = {};

  if ("title" in input) {
    const title = normalizeTitle(input.title);
    if (!title) return jsonError("A title is required.", 400);
    changes.title = title;
  }
  if ("description" in input) {
    const description = normalizeDescription(input.description);
    if (description === null) return jsonError("The description must be text.", 400);
    changes.description = description;
  }
  if (Object.keys(changes).length === 0) {
    return jsonError("Nothing to update.", 400);
  }

  const video = updateVideo(id, user.id, changes);
  if (!video) return jsonError("Recording not found.", 404);
  return NextResponse.json({ video });
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;
  const deleted = await deleteVideo(id, user.id);
  if (!deleted) return jsonError("Recording not found.", 404);
  return NextResponse.json({ ok: true });
}
