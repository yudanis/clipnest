import { NextResponse } from "next/server";
import {
  AUTHOR_MAX_LENGTH,
  COMMENT_MAX_LENGTH,
  DESCRIPTION_MAX_LENGTH,
  TITLE_MAX_LENGTH,
} from "./videos";

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024; // 4 GB per recording
export const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;

export const MIME_EXTENSIONS: Record<string, string> = {
  "video/webm": "webm",
  "video/mp4": "mp4",
  "video/ogg": "ogv",
};

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export function decodeHeader(value: string | null): string {
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function normalizeTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const title = value.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH);
  return title.length > 0 ? title : null;
}

/** Returns null when the value is not a string, otherwise the cleaned description (may be empty). */
export function normalizeDescription(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.replace(/\r\n/g, "\n").trim().slice(0, DESCRIPTION_MAX_LENGTH);
}

export function normalizeAuthor(value: unknown): string {
  if (typeof value !== "string") return "You";
  const author = value.replace(/\s+/g, " ").trim().slice(0, AUTHOR_MAX_LENGTH);
  return author || "You";
}

export function normalizeCommentBody(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const body = value.replace(/\r\n/g, "\n").trim().slice(0, COMMENT_MAX_LENGTH);
  return body.length > 0 ? body : null;
}
