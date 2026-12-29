import { NextResponse, type NextRequest } from "next/server";
import {
  decodeHeader,
  jsonError,
  normalizeDescription,
  normalizeTitle,
} from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { saveRecording } from "@/lib/recording-upload";
import { listVideos } from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const query = request.nextUrl.searchParams.get("q") ?? "";
  return NextResponse.json({ videos: listVideos(user.id, query) });
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const title = normalizeTitle(decodeHeader(request.headers.get("x-video-title")));
  if (!title) return jsonError("A title is required.", 400);

  const description =
    normalizeDescription(decodeHeader(request.headers.get("x-video-description"))) ?? "";

  const rawDuration = Number(request.headers.get("x-video-duration-ms") ?? "0");
  const durationMs = Number.isFinite(rawDuration)
    ? Math.max(0, Math.min(Math.round(rawDuration), 24 * 60 * 60 * 1000))
    : 0;

  // Recording works without Google Drive: recordings fall back to local storage and move into
  // the user's Drive automatically once they connect it.
  const result = await saveRecording({
    request,
    userId: user.id,
    title,
    description,
    durationMs,
    allowLocalFallback: true,
  });
  if (!result.ok) return result.response;
  return NextResponse.json({ video: result.video }, { status: 201 });
}
