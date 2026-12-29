import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import { NextResponse, type NextRequest } from "next/server";
import { MAX_UPLOAD_BYTES, MIME_EXTENSIONS, jsonError } from "./api-utils";
import { optimizeLocalRecording } from "./compress";
import { getDriveConnection } from "./drive-connections";
import { DriveApiError } from "./drive-errors";
import { driveErrorResponse } from "./drive-http";
import {
  deleteDriveFile,
  driveRecordingName,
  ensureFolderForUser,
  uploadFileToDrive,
} from "./google-drive";
import type { Video } from "./types";
import { createId, createVideo, getVideoFilePath } from "./videos";

class UploadTooLargeError extends Error {}

async function removeLocalFiles(paths: string[]): Promise<void> {
  const unique = [...new Set(paths)];
  await Promise.allSettled(unique.map((filePath) => fs.unlink(filePath)));
}

export type SaveRecordingInput = {
  request: NextRequest;
  userId: string;
  title: string;
  description: string;
  durationMs: number;
};

export type SaveRecordingResult =
  | { ok: true; video: Video }
  | { ok: false; response: NextResponse };

/**
 * Receives a raw recording body, compresses it locally, uploads it to the user's Google Drive
 * and creates the library metadata row. Shared by the recording studio and interview practice.
 */
export async function saveRecordingToDrive(
  input: SaveRecordingInput,
): Promise<SaveRecordingResult> {
  const { request, userId, title, description, durationMs } = input;

  const mimeType = (request.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const extension = MIME_EXTENSIONS[mimeType];
  if (!extension) {
    return {
      ok: false,
      response: jsonError(
        "Unsupported video format. Please record in a WebM or MP4 browser.",
        415,
      ),
    };
  }
  if (!request.body) {
    return { ok: false, response: jsonError("The recording data is missing.", 400) };
  }

  // New recordings always go to the user's own Google Drive. Fail fast before reading the body
  // so the browser keeps the recording in memory and can retry after reconnecting.
  const connection = getDriveConnection(userId);
  if (!connection) {
    return { ok: false, response: driveErrorResponse(new DriveApiError("not_connected")) };
  }
  if (connection.status !== "connected") {
    return {
      ok: false,
      response: driveErrorResponse(
        new DriveApiError("needs_reconnect", { message: connection.last_error || undefined }),
      ),
    };
  }

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      response: jsonError("This recording is larger than the 4 GB limit.", 413),
    };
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
      return {
        ok: false,
        response: jsonError("This recording is larger than the 4 GB limit.", 413),
      };
    }
    console.error("Failed to store recording upload:", error);
    return {
      ok: false,
      response: jsonError("The recording could not be stored. Please try again.", 500),
    };
  }

  if (bytesWritten === 0) {
    await fs.unlink(filePath).catch(() => undefined);
    return { ok: false, response: jsonError("The recording is empty. Please record again.", 400) };
  }

  // Compress to H.264/AAC MP4 while the file is still local. Anything that goes wrong
  // (missing ffmpeg, huge clip, ffmpeg error) leaves the original recording untouched.
  const optimized = await optimizeLocalRecording({
    videoId: id,
    filename,
    mimeType,
    sizeBytes: bytesWritten,
    durationMs,
    auto: true,
  });
  const finalPath = getVideoFilePath(optimized.filename);
  const localFiles = [filePath, finalPath];

  let driveFileId: string;
  try {
    const folderId = await ensureFolderForUser(userId);
    const uploaded = await uploadFileToDrive(userId, {
      name: driveRecordingName(title, optimized.filename),
      mimeType: optimized.mimeType,
      parentId: folderId,
      source: { type: "path", path: finalPath, size: optimized.sizeBytes },
    });
    driveFileId = uploaded.id;
  } catch (error) {
    await removeLocalFiles(localFiles);
    if (error instanceof DriveApiError) {
      return { ok: false, response: driveErrorResponse(error) };
    }
    console.error("Failed to upload recording to Google Drive:", error);
    return {
      ok: false,
      response: jsonError(
        "The recording could not be uploaded to Google Drive. Please try again.",
        502,
      ),
    };
  }

  try {
    const video = createVideo({
      id,
      userId,
      title,
      description,
      filename: optimized.filename,
      mimeType: optimized.mimeType,
      sizeBytes: optimized.sizeBytes,
      durationMs,
      storageProvider: "drive",
      driveFileId,
      isCompressed: optimized.isCompressed,
    });
    await removeLocalFiles(localFiles);
    return { ok: true, video };
  } catch (error) {
    console.error("Failed to save recording metadata:", error);
    await removeLocalFiles(localFiles);
    await deleteDriveFile(userId, driveFileId).catch((cleanupError) => {
      console.error(
        "Could not remove orphaned Google Drive upload:",
        cleanupError instanceof Error ? cleanupError.message : cleanupError,
      );
    });
    return {
      ok: false,
      response: jsonError("The recording could not be saved. Please try again.", 500),
    };
  }
}
