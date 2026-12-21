import fs from "node:fs/promises";
import { NextResponse, type NextRequest } from "next/server";
import { MAX_THUMBNAIL_BYTES, jsonError } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { getThumbnailFilePath, getVideo, setThumbnail } from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;
  const video = getVideo(id, user.id);
  if (!video || !video.hasThumbnail) return jsonError("Thumbnail not found.", 404);

  try {
    const data = await fs.readFile(getThumbnailFilePath(id));
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(data.byteLength),
        "Cache-Control": "private, max-age=86400",
      },
    });
  } catch {
    return jsonError("Thumbnail not found.", 404);
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;
  const video = getVideo(id, user.id);
  if (!video) return jsonError("Recording not found.", 404);

  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (contentType !== "image/jpeg") {
    return jsonError("Thumbnails must be JPEG images.", 415);
  }

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_THUMBNAIL_BYTES) {
    return jsonError("Thumbnail is too large.", 413);
  }

  let data: Buffer;
  try {
    data = Buffer.from(await request.arrayBuffer());
  } catch {
    return jsonError("Could not read the thumbnail.", 400);
  }
  if (data.byteLength === 0 || data.byteLength > MAX_THUMBNAIL_BYTES) {
    return jsonError("Thumbnail is empty or too large.", 400);
  }

  const filename = `${id}.jpg`;
  try {
    await fs.writeFile(getThumbnailFilePath(id), data, { flag: "w" });
  } catch (error) {
    console.error("Failed to store thumbnail:", error);
    return jsonError("Could not store the thumbnail.", 500);
  }

  if (!setThumbnail(id, user.id, filename)) {
    await fs.unlink(getThumbnailFilePath(id)).catch(() => undefined);
    return jsonError("Recording not found.", 404);
  }

  return NextResponse.json({ ok: true });
}
