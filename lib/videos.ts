import path from "node:path";
import { randomBytes } from "node:crypto";
import { db, thumbnailsDir, uploadsDir } from "./db";
import type { Comment, Video, VideoStorageProvider } from "./types";

export const TITLE_MAX_LENGTH = 140;
export const DESCRIPTION_MAX_LENGTH = 2000;
export const COMMENT_MAX_LENGTH = 2000;

type VideoRow = {
  id: string;
  title: string;
  description: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  duration_ms: number;
  thumbnail_filename: string | null;
  drive_thumbnail_file_id: string | null;
  is_compressed: number;
  storage_provider: string;
  views: number;
  created_at: string;
  updated_at: string;
  comment_count: number;
};

type CommentRow = {
  id: string;
  video_id: string;
  author: string;
  body: string;
  timestamp_ms: number | null;
  created_at: string;
};

export type VideoStorageRow = {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  thumbnailFilename: string | null;
  driveThumbnailFileId: string | null;
  storageProvider: VideoStorageProvider;
  driveFileId: string | null;
  isCompressed: boolean;
};

function normalizeProvider(value: string): VideoStorageProvider {
  return value === "drive" ? "drive" : "local";
}

function mapVideo(row: VideoRow): Video {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    durationMs: row.duration_ms,
    hasThumbnail: Boolean(row.thumbnail_filename || row.drive_thumbnail_file_id),
    isCompressed: Boolean(row.is_compressed),
    storageProvider: normalizeProvider(row.storage_provider),
    views: row.views,
    commentCount: row.comment_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapComment(row: CommentRow): Comment {
  return {
    id: row.id,
    videoId: row.video_id,
    author: row.author,
    body: row.body,
    timestampMs: row.timestamp_ms,
    createdAt: row.created_at,
  };
}

const videoSelect = `
  SELECT
    v.id, v.title, v.description, v.filename, v.mime_type, v.size_bytes,
    v.duration_ms, v.thumbnail_filename, v.drive_thumbnail_file_id, v.is_compressed,
    v.storage_provider, v.views, v.created_at, v.updated_at,
    (SELECT COUNT(*) FROM comments c WHERE c.video_id = v.id) AS comment_count
  FROM videos v
`;

function ownsVideo(videoId: string, userId: string): boolean {
  const row = db
    .prepare("SELECT 1 AS found FROM videos WHERE id = ? AND user_id = ?")
    .get(videoId, userId) as { found: number } | undefined;
  return Boolean(row);
}

export function createId(prefix = ""): string {
  return `${prefix}${randomBytes(8).toString("hex")}`;
}

export function listVideos(userId: string, query = ""): Video[] {
  const search = query.trim();
  if (!search) {
    const rows = db
      .prepare(
        `${videoSelect}
         WHERE v.user_id = ?
         ORDER BY v.created_at DESC, v.rowid DESC`,
      )
      .all(userId) as VideoRow[];
    return rows.map(mapVideo);
  }

  const escaped = search.replace(/[\\%_]/g, (character) => `\\${character}`);
  const pattern = `%${escaped}%`;
  const rows = db
    .prepare(
      `${videoSelect}
       WHERE v.user_id = ?
         AND (
           v.title LIKE ? ESCAPE '\\'
           OR v.description LIKE ? ESCAPE '\\'
         )
       ORDER BY v.created_at DESC, v.rowid DESC`,
    )
    .all(userId, pattern, pattern) as VideoRow[];
  return rows.map(mapVideo);
}

/** Returns the recording only when it belongs to the given user. */
export function getVideo(id: string, userId: string): Video | null {
  const row = db
    .prepare(`${videoSelect} WHERE v.id = ? AND v.user_id = ?`)
    .get(id, userId) as VideoRow | undefined;
  return row ? mapVideo(row) : null;
}

/** Owner-scoped storage details used by streaming, thumbnails, compression and deletes. */
export function getVideoStorageRow(id: string, userId: string): VideoStorageRow | null {
  const row = db
    .prepare(
      `SELECT id, title, filename, mime_type, size_bytes, duration_ms, thumbnail_filename,
              drive_thumbnail_file_id, storage_provider, drive_file_id, is_compressed
       FROM videos
       WHERE id = ? AND user_id = ?`,
    )
    .get(id, userId) as
    | {
        id: string;
        title: string;
        filename: string;
        mime_type: string;
        size_bytes: number;
        duration_ms: number;
        thumbnail_filename: string | null;
        drive_thumbnail_file_id: string | null;
        storage_provider: string;
        drive_file_id: string | null;
        is_compressed: number;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    durationMs: row.duration_ms,
    thumbnailFilename: row.thumbnail_filename,
    driveThumbnailFileId: row.drive_thumbnail_file_id,
    storageProvider: normalizeProvider(row.storage_provider),
    driveFileId: row.drive_file_id,
    isCompressed: Boolean(row.is_compressed),
  };
}

export function getVideoFilePath(filename: string): string {
  return path.join(uploadsDir, path.basename(filename));
}

export function getThumbnailFilePath(id: string): string {
  return path.join(thumbnailsDir, `${path.basename(id)}.jpg`);
}

type CreateVideoInput = {
  id: string;
  userId: string;
  title: string;
  description: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  storageProvider?: VideoStorageProvider;
  driveFileId?: string | null;
  isCompressed?: boolean;
};

export function createVideo(input: CreateVideoInput): Video {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO videos
      (id, user_id, title, description, filename, mime_type, size_bytes, duration_ms,
       is_compressed, storage_provider, drive_file_id, views, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(
    input.id,
    input.userId,
    input.title,
    input.description,
    input.filename,
    input.mimeType,
    input.sizeBytes,
    input.durationMs,
    input.isCompressed ? 1 : 0,
    input.storageProvider ?? "local",
    input.driveFileId ?? null,
    now,
    now,
  );

  const video = getVideo(input.id, input.userId);
  if (!video) throw new Error("Failed to load the video after creating it.");
  return video;
}

export function updateVideo(
  id: string,
  userId: string,
  changes: { title?: string; description?: string },
): Video | null {
  const existing = getVideo(id, userId);
  if (!existing) return null;

  const title = changes.title ?? existing.title;
  const description = changes.description ?? existing.description;
  db.prepare(
    "UPDATE videos SET title = ?, description = ?, updated_at = ? WHERE id = ? AND user_id = ?",
  ).run(title, description, new Date().toISOString(), id, userId);
  return getVideo(id, userId);
}

/**
 * Deletes the metadata row only if the recording still has the storage location the caller
 * inspected. This keeps deletes safe when a Drive migration or compression swaps files at the
 * same moment.
 */
export function deleteVideoRow(
  id: string,
  userId: string,
  guard: { storageProvider: VideoStorageProvider; driveFileId: string | null },
): boolean {
  const result = db
    .prepare(
      `DELETE FROM videos
       WHERE id = ? AND user_id = ? AND storage_provider = ?
         AND COALESCE(drive_file_id, '') = ?`,
    )
    .run(id, userId, guard.storageProvider, guard.driveFileId ?? "");
  return result.changes > 0;
}

export function incrementViews(id: string, userId: string): number | null {
  const result = db
    .prepare("UPDATE videos SET views = views + 1 WHERE id = ? AND user_id = ?")
    .run(id, userId);
  if (result.changes === 0) return null;
  const row = db
    .prepare("SELECT views FROM videos WHERE id = ? AND user_id = ?")
    .get(id, userId) as { views: number } | undefined;
  return row?.views ?? null;
}

export function markVideoCompressed(
  id: string,
  userId: string,
  file: {
    filename: string;
    mimeType: string;
    sizeBytes: number;
    driveFileId?: string | null;
    /** Only swap the files if the recording still points at the source we compressed. */
    expected: {
      storageProvider: VideoStorageProvider;
      filename: string;
      driveFileId: string | null;
    };
  },
): Video | null {
  const result = db
    .prepare(
      `UPDATE videos
       SET filename = ?, mime_type = ?, size_bytes = ?, is_compressed = 1,
           drive_file_id = COALESCE(?, drive_file_id), updated_at = ?
       WHERE id = ? AND user_id = ?
         AND storage_provider = ?
         AND filename = ?
         AND COALESCE(drive_file_id, '') = ?`,
    )
    .run(
      file.filename,
      file.mimeType,
      file.sizeBytes,
      file.driveFileId ?? null,
      new Date().toISOString(),
      id,
      userId,
      file.expected.storageProvider,
      file.expected.filename,
      file.expected.driveFileId ?? "",
    );
  return result.changes > 0 ? getVideo(id, userId) : null;
}

export function setThumbnail(
  id: string,
  userId: string,
  file: { filename: string | null; driveThumbnailFileId: string | null },
): boolean {
  const result = db
    .prepare(
      `UPDATE videos
       SET thumbnail_filename = ?, drive_thumbnail_file_id = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(file.filename, file.driveThumbnailFileId, id, userId);
  return result.changes > 0;
}

/** Moves a still-local recording to Drive after its file has been uploaded. */
export function promoteVideoToDrive(
  id: string,
  userId: string,
  input: { expectedFilename: string; driveFileId: string; sizeBytes: number },
): boolean {
  const result = db
    .prepare(
      `UPDATE videos
       SET storage_provider = 'drive', drive_file_id = ?, size_bytes = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND storage_provider = 'local' AND filename = ?`,
    )
    .run(
      input.driveFileId,
      input.sizeBytes,
      new Date().toISOString(),
      id,
      userId,
      input.expectedFilename,
    );
  return result.changes > 0;
}

/** Attaches a Drive poster frame and drops the local thumbnail reference in one step. */
export function promoteThumbnailToDrive(
  id: string,
  userId: string,
  input: { expectedFilename: string; driveThumbnailFileId: string },
): boolean {
  const result = db
    .prepare(
      `UPDATE videos
       SET drive_thumbnail_file_id = ?, thumbnail_filename = NULL, updated_at = ?
       WHERE id = ? AND user_id = ? AND thumbnail_filename = ?
         AND (drive_thumbnail_file_id IS NULL OR drive_thumbnail_file_id = '')`,
    )
    .run(
      input.driveThumbnailFileId,
      new Date().toISOString(),
      id,
      userId,
      input.expectedFilename,
    );
  return result.changes > 0;
}

/** Recordings (or poster frames) that still live on local disk and should move to Drive. */
export function listDriveMigrationCandidateIds(userId: string): string[] {
  const rows = db
    .prepare(
      `SELECT id FROM videos
       WHERE user_id = ?
         AND (
           storage_provider = 'local'
           OR (
             thumbnail_filename IS NOT NULL
             AND (drive_thumbnail_file_id IS NULL OR drive_thumbnail_file_id = '')
           )
         )
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(userId) as Array<{ id: string }>;
  return rows.map((row) => row.id);
}

export function listComments(videoId: string, userId: string): Comment[] | null {
  if (!ownsVideo(videoId, userId)) return null;
  const rows = db
    .prepare(
      `SELECT id, video_id, author, body, timestamp_ms, created_at
       FROM comments
       WHERE video_id = ?
       ORDER BY created_at DESC, rowid DESC`,
    )
    .all(videoId) as CommentRow[];
  return rows.map(mapComment);
}

export function addComment(input: {
  videoId: string;
  userId: string;
  author: string;
  body: string;
  timestampMs: number | null;
}): Comment | null {
  if (!ownsVideo(input.videoId, input.userId)) return null;

  const id = createId("c_");
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO comments (id, video_id, user_id, author, body, timestamp_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.videoId,
    input.userId,
    input.author,
    input.body,
    input.timestampMs,
    createdAt,
  );

  return {
    id,
    videoId: input.videoId,
    author: input.author,
    body: input.body,
    timestampMs: input.timestampMs,
    createdAt,
  };
}

export function deleteComment(videoId: string, commentId: string, userId: string): boolean {
  const result = db
    .prepare(
      `DELETE FROM comments
       WHERE id = ?
         AND video_id = ?
         AND EXISTS (
           SELECT 1 FROM videos v WHERE v.id = comments.video_id AND v.user_id = ?
         )`,
    )
    .run(commentId, videoId, userId);
  return result.changes > 0;
}
