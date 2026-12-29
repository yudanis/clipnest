import fs from "node:fs/promises";
import path from "node:path";
import { thumbnailsDir } from "./db";
import { DriveApiError } from "./drive-errors";
import { deleteDriveFile } from "./google-drive";
import {
  deleteVideoRow,
  getVideoFilePath,
  getVideoStorageRow,
} from "./videos";

export type DeleteVideoResult = "deleted" | "not_found";

/**
 * Deletes a recording from wherever it lives. Drive files are removed first: if Google Drive
 * refuses the delete, the metadata row stays so the user can retry instead of Clipnest silently
 * leaving an orphaned file behind. Drive deletes are idempotent (404 counts as gone), so a
 * retry after a partial failure is safe.
 */
export async function deleteVideoForUser(
  id: string,
  userId: string,
): Promise<DeleteVideoResult> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const row = getVideoStorageRow(id, userId);
    if (!row) return "not_found";

    if (row.driveFileId) {
      await deleteDriveFile(userId, row.driveFileId);
    }
    if (row.driveThumbnailFileId) {
      await deleteDriveFile(userId, row.driveThumbnailFileId);
    }

    const deleted = deleteVideoRow(id, userId, {
      storageProvider: row.storageProvider,
      driveFileId: row.driveFileId,
    });
    if (!deleted) {
      // A Drive migration or compression changed the storage location mid-delete. Re-read the
      // row and remove the files it points to now.
      continue;
    }

    const cleanup: Array<Promise<unknown>> = [];
    if (row.storageProvider === "local") {
      cleanup.push(fs.unlink(getVideoFilePath(row.filename)));
    }
    if (row.thumbnailFilename) {
      cleanup.push(fs.unlink(path.join(thumbnailsDir, path.basename(row.thumbnailFilename))));
    }
    await Promise.allSettled(cleanup);
    return "deleted";
  }

  // The recording kept changing storage location; surface it as a failure callers can map.
  throw new DriveApiError("failed", {
    message: "The recording changed while it was being deleted. Please try again.",
  });
}
