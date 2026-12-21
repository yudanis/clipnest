import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { optimizeStoredVideo, VideoCompressionError } from "@/lib/compress";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;

  try {
    const result = await optimizeStoredVideo(id, { auto: false, userId: user.id });
    if (!result) return jsonError("Recording not found.", 404);
    return NextResponse.json({ video: result.video, compressed: result.compressed });
  } catch (error) {
    if (error instanceof VideoCompressionError) {
      const status = error.code === "unavailable" ? 503 : error.code === "busy" ? 409 : 500;
      return jsonError(error.message, status);
    }
    console.error("Compression request failed:", error);
    return jsonError("The video could not be compressed.", 500);
  }
}
