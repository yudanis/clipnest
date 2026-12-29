import fs from "node:fs/promises";
import path from "node:path";
import { db, thumbnailsDir, uploadsDir } from "./db";
import { getDriveConnection, setMigrationState } from "./drive-connections";
import { DriveApiError, isDriveApiError } from "./drive-errors";
import {
  deleteDriveFile,
  driveRecordingName,
  driveThumbnailName,
  ensureFolderForUser,
  uploadFileToDrive,
} from "./google-drive";
import {
  getVideoStorageRow,
  listDriveMigrationCandidateIds,
  promoteThumbnailToDrive,
  promoteVideoToDrive,
} from "./videos";

const runningJobs = new Map<string, Promise<void>>();

export function isDriveMigrationRunning(userId: string): boolean {
  return runningJobs.has(userId);
}

function countPending(userId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM videos
       WHERE user_id = ?
         AND (
           storage_provider = 'local'
           OR (
             thumbnail_filename IS NOT NULL
             AND (drive_thumbnail_file_id IS NULL OR drive_thumbnail_file_id = '')
           )
         )`,
    )
    .get(userId) as { count: number };
  return row.count;
}

async function migrateOneVideo(userId: string, videoId: string): Promise<void> {
  let row = getVideoStorageRow(videoId, userId);
  if (!row) return;

  if (row.storageProvider === "local") {
    const sourcePath = path.join(uploadsDir, path.basename(row.filename));
    const stat = await fs.stat(sourcePath).catch(() => null);
    if (!stat || !stat.isFile() || stat.size === 0) {
      throw new DriveApiError("failed", {
        message: `The local file for “${row.title}” is missing, so it couldn't be moved to Google Drive.`,
      });
    }

    const folderId = await ensureFolderForUser(userId);
    const uploaded = await uploadFileToDrive(userId, {
      name: driveRecordingName(row.title, row.filename),
      mimeType: row.mimeType,
      parentId: folderId,
      source: { type: "path", path: sourcePath, size: stat.size },
    });

    const promoted = promoteVideoToDrive(videoId, userId, {
      expectedFilename: row.filename,
      driveFileId: uploaded.id,
      sizeBytes: stat.size,
    });
    if (!promoted) {
      // The recording was deleted, compressed or already moved while the upload was in flight.
      await deleteDriveFile(userId, uploaded.id).catch((error) => {
        console.error(
          "Could not remove an unused Google Drive migration upload:",
          error instanceof Error ? error.message : error,
        );
      });
      return;
    }

    await fs.unlink(sourcePath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") {
        console.error(
          "Moved recording to Google Drive, but could not delete its local copy:",
          error.message,
        );
      }
    });

    row = getVideoStorageRow(videoId, userId);
    if (!row) return;
  }

  // Upload a local poster frame for a Drive-stored recording, if one is still on disk.
  if (row.thumbnailFilename && !row.driveThumbnailFileId) {
    const thumbPath = path.join(thumbnailsDir, path.basename(row.thumbnailFilename));
    const data = await fs.readFile(thumbPath).catch(() => null);
    if (!data || data.byteLength === 0) {
      // Drop a dangling reference so the recording doesn't claim a poster it can't show.
      db.prepare(
        "UPDATE videos SET thumbnail_filename = NULL WHERE id = ? AND user_id = ? AND thumbnail_filename = ?",
      ).run(videoId, userId, row.thumbnailFilename);
      return;
    }

    const folderId = await ensureFolderForUser(userId);
    const uploaded = await uploadFileToDrive(userId, {
      name: driveThumbnailName(videoId),
      mimeType: "image/jpeg",
      parentId: folderId,
      source: { type: "buffer", data },
    });

    const promoted = promoteThumbnailToDrive(videoId, userId, {
      expectedFilename: row.thumbnailFilename,
      driveThumbnailFileId: uploaded.id,
    });
    if (!promoted) {
      await deleteDriveFile(userId, uploaded.id).catch((error) => {
        console.error(
          "Could not remove an unused Google Drive thumbnail upload:",
          error instanceof Error ? error.message : error,
        );
      });
      return;
    }

    await fs.unlink(thumbPath).catch(() => undefined);
  }
}

async function runDriveMigration(userId: string): Promise<void> {
  const connection = getDriveConnection(userId);
  if (!connection) return;

  setMigrationState(userId, "running");
  const candidateIds = listDriveMigrationCandidateIds(userId);
  const errors: string[] = [];
  let stopEarly = false;

  for (const videoId of candidateIds) {
    if (stopEarly) break;
    try {
      await migrateOneVideo(userId, videoId);
    } catch (error) {
      if (isDriveApiError(error)) {
        errors.push(error.message);
        if (
          error.code === "needs_reconnect" ||
          error.code === "not_connected" ||
          error.code === "not_configured"
        ) {
          stopEarly = true;
        }
      } else {
        console.error(`Failed to move video ${videoId} to Google Drive:`, error);
        errors.push("One of your recordings couldn't be moved to Google Drive. Please try again.");
      }
    }
  }

  if (countPending(userId) === 0) {
    setMigrationState(userId, "completed");
    return;
  }

  const uniqueErrors = [...new Set(errors)];
  setMigrationState(
    userId,
    "error",
    uniqueErrors.slice(0, 2).join(" ") ||
      "Some recordings are still saved on this server. Retry moving them to Google Drive.",
  );
}

/** Starts (or joins) the background move of local recordings into the user's Drive. */
export function startDriveMigration(userId: string): void {
  if (runningJobs.has(userId)) return;

  const job = runDriveMigration(userId)
    .catch((error) => {
      console.error("Google Drive migration failed unexpectedly:", error);
      try {
        setMigrationState(
          userId,
          "error",
          isDriveApiError(error)
            ? error.message
            : "Moving recordings to Google Drive failed unexpectedly. Please try again.",
        );
      } catch (stateError) {
        console.error("Could not record the Google Drive migration failure:", stateError);
      }
    })
    .finally(() => {
      runningJobs.delete(userId);
    });
  runningJobs.set(userId, job);
}

/**
 * Called when the client asks for Drive status. If the server restarted while a migration was
 * in progress, the stored "running" state is picked up and the remaining files are processed.
 */
export function resumeDriveMigrationIfNeeded(userId: string): void {
  if (runningJobs.has(userId)) return;
  const connection = getDriveConnection(userId);
  if (!connection || connection.status !== "connected") return;
  if (connection.migration_status !== "running") return;

  if (countPending(userId) === 0) {
    setMigrationState(userId, "completed");
    return;
  }
  startDriveMigration(userId);
}
