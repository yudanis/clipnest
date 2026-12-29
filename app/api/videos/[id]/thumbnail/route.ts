import fs from "node:fs/promises";
import { NextResponse, type NextRequest } from "next/server";
import { MAX_THUMBNAIL_BYTES, jsonError } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { DriveApiError } from "@/lib/drive-errors";
import { driveErrorResponse } from "@/lib/drive-http";
import {
  deleteDriveFile,
  downloadDriveFile,
  driveThumbnailName,
  ensureFolderForUser,
  uploadFileToDrive,
} from "@/lib/google-drive";
import { getThumbnailFilePath, getVideoStorageRow, setThumbnail } from "@/lib/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

async function readDriveThumbnail(userId: string, fileId: string): Promise<Buffer | null> {
  const upstream = await downloadDriveFile(userId, fileId);
  const data = Buffer.from(await upstream.arrayBuffer());
  return data.byteLength > 0 ? data : null;
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;
  const storage = getVideoStorageRow(id, user.id);
  if (!storage || (!storage.thumbnailFilename && !storage.driveThumbnailFileId)) {
    return jsonError("Thumbnail not found.", 404);
  }

  if (storage.driveThumbnailFileId) {
    try {
      const data = await readDriveThumbnail(user.id, storage.driveThumbnailFileId);
      if (!data) return jsonError("Thumbnail not found.", 404);
      return new Response(new Uint8Array(data), {
        headers: {
          "Content-Type": "image/jpeg",
          "Content-Length": String(data.byteLength),
          "Cache-Control": "private, max-age=86400",
        },
      });
    } catch (error) {
      if (error instanceof DriveApiError && error.code === "not_found") {
        return jsonError("Thumbnail not found.", 404);
      }
      return driveErrorResponse(error);
    }
  }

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
  const storage = getVideoStorageRow(id, user.id);
  if (!storage) return jsonError("Recording not found.", 404);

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

  if (storage.storageProvider === "drive") {
    let driveThumbnailId: string;
    try {
      const folderId = await ensureFolderForUser(user.id);
      const uploaded = await uploadFileToDrive(user.id, {
        name: driveThumbnailName(id),
        mimeType: "image/jpeg",
        parentId: folderId,
        source: { type: "buffer", data },
      });
      driveThumbnailId = uploaded.id;
    } catch (error) {
      if (error instanceof DriveApiError) return driveErrorResponse(error);
      console.error("Failed to upload thumbnail to Google Drive:", error);
      return jsonError("Could not store the thumbnail.", 502);
    }

    if (!setThumbnail(id, user.id, { filename: null, driveThumbnailFileId: driveThumbnailId })) {
      await deleteDriveFile(user.id, driveThumbnailId).catch(() => undefined);
      return jsonError("Recording not found.", 404);
    }
    if (
      storage.driveThumbnailFileId &&
      storage.driveThumbnailFileId !== driveThumbnailId
    ) {
      await deleteDriveFile(user.id, storage.driveThumbnailFileId).catch((error) => {
        console.error(
          "Replaced Drive thumbnail, but could not remove the old one:",
          error instanceof Error ? error.message : error,
        );
      });
    }
    return NextResponse.json({ ok: true });
  }

  const filename = `${id}.jpg`;
  try {
    await fs.writeFile(getThumbnailFilePath(id), data, { flag: "w" });
  } catch (error) {
    console.error("Failed to store thumbnail:", error);
    return jsonError("Could not store the thumbnail.", 500);
  }

  if (!setThumbnail(id, user.id, { filename, driveThumbnailFileId: null })) {
    await fs.unlink(getThumbnailFilePath(id)).catch(() => undefined);
    return jsonError("Recording not found.", 404);
  }

  return NextResponse.json({ ok: true });
}
