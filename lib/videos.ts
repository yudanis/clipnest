import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { db, thumbnailsDir, uploadsDir } from "./db";
import type { Comment, Video, VideoSource } from "./types";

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
  is_compressed: number;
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

function mapVideo(row: VideoRow): Video {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    durationMs: row.duration_ms,
    hasThumbnail: Boolean(row.thumbnail_filename),
    isCompressed: Boolean(row.is_compressed),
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
    v.duration_ms, v.thumbnail_filename, v.is_compressed, v.views, v.created_at, v.updated_at,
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

export function getVideoSource(id: string, userId: string): VideoSource | null {
  const row = db
    .prepare(
      "SELECT id, title, filename, mime_type FROM videos WHERE id = ? AND user_id = ?",
    )
    .get(id, userId) as
    | { id: string; title: string; filename: string; mime_type: string }
    | undefined;
  if (!row) return null;
  return { id: row.id, title: row.title, filename: row.filename, mimeType: row.mime_type };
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
};

export function createVideo(input: CreateVideoInput): Video {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO videos
      (id, user_id, title, description, filename, mime_type, size_bytes, duration_ms, views, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(
    input.id,
    input.userId,
    input.title,
    input.description,
    input.filename,
    input.mimeType,
    input.sizeBytes,
    input.durationMs,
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

export async function deleteVideo(id: string, userId: string): Promise<boolean> {
  const row = db
    .prepare("SELECT filename, thumbnail_filename FROM videos WHERE id = ? AND user_id = ?")
    .get(id, userId) as { filename: string; thumbnail_filename: string | null } | undefined;
  if (!row) return false;

  const result = db.prepare("DELETE FROM videos WHERE id = ? AND user_id = ?").run(id, userId);
  if (result.changes === 0) return false;

  await Promise.allSettled([
    fs.unlink(getVideoFilePath(row.filename)),
    row.thumbnail_filename
      ? fs.unlink(path.join(thumbnailsDir, path.basename(row.thumbnail_filename)))
      : Promise.resolve(),
  ]);

  return true;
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
  file: { filename: string; mimeType: string; sizeBytes: number },
): Video | null {
  const result = db
    .prepare(
      `UPDATE videos
       SET filename = ?, mime_type = ?, size_bytes = ?, is_compressed = 1, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(file.filename, file.mimeType, file.sizeBytes, new Date().toISOString(), id, userId);
  return result.changes > 0 ? getVideo(id, userId) : null;
}

export function setThumbnail(id: string, userId: string, filename: string): boolean {
  const result = db
    .prepare("UPDATE videos SET thumbnail_filename = ? WHERE id = ? AND user_id = ?")
    .run(filename, id, userId);
  return result.changes > 0;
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
