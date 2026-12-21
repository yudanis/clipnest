import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import { NextResponse, type NextRequest } from "next/server";
import {
  MAX_UPLOAD_BYTES,
  MIME_EXTENSIONS,
  decodeHeader,
  jsonError,
  normalizeDescription,
  normalizeTitle,
} from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { optimizeStoredVideo } from "@/lib/compress";
import {
  createId,
  createVideo,
  getVideoFilePath,
  listVideos,
} from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

class UploadTooLargeError extends Error {}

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

  const mimeType = (request.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const extension = MIME_EXTENSIONS[mimeType];
  if (!extension) {
    return jsonError("Unsupported video format. Please record in a WebM or MP4 browser.", 415);
  }
  if (!request.body) return jsonError("The recording data is missing.", 400);

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD_BYTES) {
    return jsonError("This recording is larger than the 4 GB limit.", 413);
  }

  const id = createId();
  const filename = `${id}.${extension}`;
  const filePath = getVideoFilePath(filename);
  let bytesWritten = 0;

  try {
    const source = Readable.fromWeb(request.body as unknown as NodeWebReadableStream);
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytesWritten += chunk.length;
        if (bytesWritten > MAX_UPLOAD_BYTES) {
          callback(new UploadTooLargeError());
          return;
        }
        callback(null, chunk);
      },
    });
    await pipeline(source, limiter, createWriteStream(filePath, { flags: "wx" }));
  } catch (error) {
    await fs.unlink(filePath).catch(() => undefined);
    if (error instanceof UploadTooLargeError) {
      return jsonError("This recording is larger than the 4 GB limit.", 413);
    }
    console.error("Failed to store recording upload:", error);
    return jsonError("The recording could not be stored. Please try again.", 500);
  }

  if (bytesWritten === 0) {
    await fs.unlink(filePath).catch(() => undefined);
    return jsonError("The recording is empty. Please record again.", 400);
  }

  try {
    let video = createVideo({
      id,
      userId: user.id,
      title,
      description,
      filename,
      mimeType,
      sizeBytes: bytesWritten,
      durationMs,
    });

    // Compress to H.264/AAC MP4 when ffmpeg is available. Anything that goes wrong here
    // (missing ffmpeg, huge clip, ffmpeg error) leaves the original recording untouched.
    try {
      const optimized = await optimizeStoredVideo(video.id, { auto: true, userId: user.id });
      if (optimized) video = optimized.video;
    } catch (compressionError) {
      console.error(
        "Automatic compression skipped; keeping the original recording:",
        compressionError instanceof Error ? compressionError.message : compressionError,
      );
    }

    return NextResponse.json({ video }, { status: 201 });
  } catch (error) {
    await fs.unlink(filePath).catch(() => undefined);
    console.error("Failed to save recording metadata:", error);
    return jsonError("The recording could not be saved. Please try again.", 500);
  }
}
