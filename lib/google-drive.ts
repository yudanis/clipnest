import fs from "node:fs/promises";
import path from "node:path";
import {
  getDriveAccessToken,
  getDriveConnection,
  setDriveFolderId,
  setDriveNeedsReconnect,
} from "./drive-connections";
import { DriveApiError, isDriveApiError } from "./drive-errors";

const FOLDER_NAME = "Clipnest";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024; // Google requires chunk sizes to be multiples of 256 KiB.
const MAX_CHUNK_ATTEMPTS = 6;
const MAX_REQUEST_ATTEMPTS = 4;
const RETRY_BASE_MS = 400;
const MAX_RETRY_DELAY_MS = 30_000;

export function driveApiBase(): string {
  return (
    process.env.GOOGLE_DRIVE_API_URL?.trim() || "https://www.googleapis.com/drive/v3"
  ).replace(/\/+$/, "");
}

export function driveUploadBase(): string {
  return (
    process.env.GOOGLE_DRIVE_UPLOAD_URL?.trim() || "https://www.googleapis.com/upload/drive/v3"
  ).replace(/\/+$/, "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Drains a small response body so the connection can be reused. `body.cancel()` can stall inside
 * Next.js's patched fetch runtime, so error/empty responses are consumed with arrayBuffer().
 */
async function discardResponseBody(response: Response): Promise<void> {
  try {
    if (response.body) await response.arrayBuffer();
  } catch {
    // The body is already closed or the connection dropped; nothing to clean up.
  }
}

function retryDelay(attempt: number, retryAfterMs: number | null = null): number {
  if (retryAfterMs !== null && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.min(retryAfterMs, MAX_RETRY_DELAY_MS);
  }
  const exponential = RETRY_BASE_MS * 2 ** Math.max(0, attempt - 1);
  return Math.min(exponential + Math.floor(Math.random() * 150), MAX_RETRY_DELAY_MS);
}

function parseRetryAfterMs(response: Response): number | null {
  const raw = response.headers.get("retry-after");
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(raw);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

function isRetryableDriveError(error: unknown): boolean {
  return isDriveApiError(error) && (error.code === "rate_limited" || error.code === "unavailable");
}

async function withDriveRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number } = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? MAX_REQUEST_ATTEMPTS;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableDriveError(error) || attempt >= maxAttempts) throw error;
      const driveError = error as DriveApiError;
      await sleep(retryDelay(attempt, driveError.retryAfterMs));
    }
  }
}

function isQuotaReason(reason: string): boolean {
  return (
    reason === "storageQuotaExceeded" ||
    reason === "quotaExceeded" ||
    reason === "teamDriveFileLimitExceeded"
  );
}

function isRateLimitReason(reason: string): boolean {
  return (
    reason === "userRateLimitExceeded" ||
    reason === "rateLimitExceeded" ||
    reason === "sharingRateLimitExceeded" ||
    reason === "dailyLimitExceeded" ||
    reason === "backendError"
  );
}

async function parseDriveError(response: Response): Promise<DriveApiError> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  const errorField =
    payload && typeof payload === "object"
      ? (payload as { error?: unknown }).error
      : undefined;
  let detail = "";
  let googleStatus = "";
  const reasons: string[] = [];

  if (typeof errorField === "string") {
    detail = errorField;
  } else if (errorField && typeof errorField === "object") {
    const record = errorField as {
      message?: unknown;
      status?: unknown;
      errors?: unknown;
    };
    if (typeof record.message === "string") detail = record.message;
    if (typeof record.status === "string") googleStatus = record.status;
    if (Array.isArray(record.errors)) {
      for (const item of record.errors) {
        if (item && typeof item === "object") {
          const reason = (item as { reason?: unknown }).reason;
          if (typeof reason === "string") reasons.push(reason);
        }
      }
    }
  }

  const status = response.status;
  const base = {
    upstreamStatus: status,
    retryAfterMs: parseRetryAfterMs(response),
    detail: detail || null,
  };
  const lowerDetail = detail.toLowerCase();

  if (status === 401) return new DriveApiError("needs_reconnect", base);
  if (status === 403) {
    if (
      reasons.some(isQuotaReason) ||
      /storage quota|quota exceeded|quotaexceeded|not enough storage/i.test(lowerDetail)
    ) {
      return new DriveApiError("quota", base);
    }
    if (
      reasons.some(isRateLimitReason) ||
      googleStatus === "RESOURCE_EXHAUSTED" ||
      /rate limit|too many requests|user rate limit/i.test(lowerDetail)
    ) {
      return new DriveApiError("rate_limited", base);
    }
    if (
      googleStatus === "PERMISSION_DENIED" ||
      reasons.some(
        (reason) =>
          reason === "authError" ||
          reason === "insufficientPermissions" ||
          reason === "insufficientFilePermissions",
      )
    ) {
      return new DriveApiError("needs_reconnect", base);
    }
    return new DriveApiError("forbidden", base);
  }
  if (status === 429) return new DriveApiError("rate_limited", base);
  if (status === 404) return new DriveApiError("not_found", base);
  if (status >= 500) return new DriveApiError("unavailable", base);
  return new DriveApiError("failed", base);
}

function noteNeedsReconnect(userId: string, error: DriveApiError): DriveApiError {
  if (error.code === "needs_reconnect") {
    setDriveNeedsReconnect(
      userId,
      "Google Drive access was revoked or expired. Reconnect Google Drive to continue.",
    );
  }
  return error;
}

async function driveErrorFromResponse(userId: string, response: Response): Promise<DriveApiError> {
  return noteNeedsReconnect(userId, await parseDriveError(response));
}

async function authorizedFetch(
  userId: string,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const send = async (token: string): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    try {
      return await fetch(url, { ...init, headers, cache: "no-store" });
    } catch (error) {
      console.error(
        "Google Drive network request failed:",
        error instanceof Error ? error.message : error,
      );
      throw new DriveApiError("unavailable");
    }
  };

  const token = await getDriveAccessToken(userId);
  let response = await send(token);
  if (response.status !== 401) return response;

  await discardResponseBody(response);
  const refreshed = await getDriveAccessToken(userId, { forceRefresh: true });
  response = await send(refreshed);
  if (response.status === 401) {
    await discardResponseBody(response);
    setDriveNeedsReconnect(
      userId,
      "Google Drive rejected the saved authorization. Reconnect Google Drive to continue.",
    );
    throw new DriveApiError("needs_reconnect");
  }
  return response;
}

/** Creates or reuses the visible "Clipnest" folder in the user's My Drive. */
export async function findOrCreateClipnestFolder(accessToken: string): Promise<{ id: string }> {
  const query = `name = '${FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and trashed = false and 'root' in parents`;
  const listUrl = `${driveApiBase()}/files?${new URLSearchParams({
    q: query,
    fields: "files(id,name)",
    spaces: "drive",
    pageSize: "10",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  })}`;

  let listResponse: Response;
  try {
    listResponse = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
  } catch (error) {
    console.error("Google Drive folder lookup failed:", error);
    throw new DriveApiError("unavailable");
  }
  if (!listResponse.ok) throw await parseDriveError(listResponse);

  const listPayload = (await listResponse.json().catch(() => ({}))) as {
    files?: Array<{ id?: unknown }>;
  };
  const existing = listPayload.files?.find(
    (file) => typeof file.id === "string" && file.id.length > 0,
  );
  if (existing && typeof existing.id === "string") return { id: existing.id };

  let createResponse: Response;
  try {
    createResponse = await fetch(
      `${driveApiBase()}/files?fields=id,name&supportsAllDrives=true`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
        },
        body: JSON.stringify({
          name: FOLDER_NAME,
          mimeType: FOLDER_MIME,
          parents: ["root"],
        }),
        cache: "no-store",
      },
    );
  } catch (error) {
    console.error("Google Drive folder creation failed:", error);
    throw new DriveApiError("unavailable");
  }
  if (!createResponse.ok) throw await parseDriveError(createResponse);

  const created = (await createResponse.json().catch(() => ({}))) as { id?: unknown };
  if (typeof created.id !== "string" || !created.id) throw new DriveApiError("failed");
  return { id: created.id };
}

/**
 * Returns the user's Clipnest folder id, recreating the folder if it was deleted or trashed in
 * Google Drive. Runs before every upload so a missing folder never leaves temporary files behind
 * after an otherwise successful recording.
 */
export async function ensureFolderForUser(userId: string): Promise<string> {
  const connection = getDriveConnection(userId);
  if (!connection) throw new DriveApiError("not_connected");
  if (connection.status !== "connected") {
    throw new DriveApiError("needs_reconnect", {
      message: connection.last_error || undefined,
    });
  }

  if (connection.folder_id) {
    const folderId = connection.folder_id;
    try {
      const folder = await withDriveRetry(async () => {
        const response = await authorizedFetch(
          userId,
          `${driveApiBase()}/files/${encodeURIComponent(folderId)}?fields=id,trashed&supportsAllDrives=true`,
          { method: "GET" },
        );
        if (!response.ok) throw await driveErrorFromResponse(userId, response);
        return (await response.json().catch(() => ({}))) as { trashed?: unknown };
      });
      if (folder.trashed !== true) return folderId;
    } catch (error) {
      if (!(isDriveApiError(error) && error.code === "not_found")) throw error;
    }
  }

  const folder = await withDriveRetry(async () =>
    findOrCreateClipnestFolder(await getDriveAccessToken(userId)),
  );
  setDriveFolderId(userId, folder.id);
  return folder.id;
}

export function driveRecordingName(title: string, filename: string): string {
  const extension = path.extname(filename).replace(/^\./, "").toLowerCase() || "mp4";
  const base = title
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${base || "Clipnest recording"}.${extension}`;
}

export function driveThumbnailName(videoId: string): string {
  return `poster-${videoId}.jpg`;
}

export type DriveUploadSource =
  | { type: "path"; path: string; size: number }
  | { type: "buffer"; data: Buffer };

export type DriveUploadInput = {
  name: string;
  mimeType: string;
  parentId: string;
  source: DriveUploadSource;
};

/** `Range: bytes=0-1048575` → 1048576 (the next byte offset Google still needs). */
function parseAcknowledgedOffset(rangeHeader: string | null): number | null {
  if (!rangeHeader) return null;
  const match = /^bytes=0-(\d+)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const lastByte = Number(match[1]);
  return Number.isSafeInteger(lastByte) && lastByte >= 0 ? lastByte + 1 : null;
}

async function queryUploadStatus(
  sessionUrl: string,
  size: number,
  currentOffset: number,
): Promise<{ done: true; id: string } | { done: false; offset: number }> {
  let response: Response;
  try {
    response = await fetch(sessionUrl, {
      method: "PUT",
      headers: { "Content-Length": "0", "Content-Range": `bytes */${size}` },
      cache: "no-store",
    });
  } catch (error) {
    console.error(
      "Google Drive resumable upload status check failed:",
      error instanceof Error ? error.message : error,
    );
    throw new DriveApiError("unavailable");
  }

  if (response.status === 200 || response.status === 201) {
    const payload = (await response.json().catch(() => ({}))) as { id?: unknown };
    if (typeof payload.id === "string" && payload.id) return { done: true, id: payload.id };
    throw new DriveApiError("failed");
  }
  if (response.status === 308) {
    const next = parseAcknowledgedOffset(response.headers.get("range"));
    await discardResponseBody(response);
    return { done: false, offset: next !== null && next > currentOffset ? next : currentOffset };
  }
  throw await parseDriveError(response);
}

/**
 * Uploads a file with Google's resumable upload protocol in 8 MiB chunks. Bytes are read from
 * disk chunk by chunk, so multi-gigabyte recordings never sit in memory. Chunks that fail with
 * network errors, rate limits or 5xx responses are retried and the upload offset is re-queried
 * from Google before continuing.
 */
export async function uploadFileToDrive(
  userId: string,
  input: DriveUploadInput,
): Promise<{ id: string }> {
  const size = input.source.type === "path" ? input.source.size : input.source.data.byteLength;
  if (!Number.isFinite(size) || size <= 0) {
    throw new DriveApiError("failed", { message: "The file is empty and cannot be uploaded." });
  }

  const initUrl = `${driveUploadBase()}/files?${new URLSearchParams({
    uploadType: "resumable",
    supportsAllDrives: "true",
    fields: "id,name,size",
  })}`;
  const sessionUrl = await withDriveRetry(async () => {
    const response = await authorizedFetch(userId, initUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": input.mimeType,
        "X-Upload-Content-Length": String(size),
      },
      body: JSON.stringify({
        name: input.name,
        mimeType: input.mimeType,
        parents: [input.parentId],
      }),
    });
    if (!response.ok) throw await driveErrorFromResponse(userId, response);
    const location = response.headers.get("location");
    await discardResponseBody(response);
    if (!location) throw new DriveApiError("failed");
    return location;
  });

  const handle = input.source.type === "path" ? await fs.open(input.source.path, "r") : null;
  try {
    let offset = 0;
    let failures = 0;

    while (offset < size) {
      const chunkLength = Math.min(UPLOAD_CHUNK_BYTES, size - offset);
      let chunk: Buffer;
      if (input.source.type === "path") {
        if (!handle) throw new DriveApiError("failed");
        chunk = Buffer.allocUnsafe(chunkLength);
        const { bytesRead } = await handle.read(chunk, 0, chunkLength, offset);
        if (bytesRead !== chunkLength) {
          throw new DriveApiError("failed", {
            message:
              "The recording file changed while it was being uploaded to Google Drive. Please try again.",
          });
        }
      } else {
        chunk = input.source.data.subarray(offset, offset + chunkLength);
      }

      const end = offset + chunk.length - 1;
      let response: Response | null = null;
      let error: DriveApiError | null = null;
      try {
        response = await fetch(sessionUrl, {
          method: "PUT",
          headers: {
            "Content-Length": String(chunk.length),
            "Content-Range": `bytes ${offset}-${end}/${size}`,
          },
          body: new Uint8Array(chunk),
          cache: "no-store",
        });
      } catch (fetchError) {
        error = new DriveApiError("unavailable", {
          detail: fetchError instanceof Error ? fetchError.message : String(fetchError),
        });
      }

      if (response) {
        if (response.status === 200 || response.status === 201) {
          const payload = (await response.json().catch(() => ({}))) as { id?: unknown };
          if (typeof payload.id === "string" && payload.id) return { id: payload.id };
          throw new DriveApiError("failed");
        }
        if (response.status === 308) {
          const next = parseAcknowledgedOffset(response.headers.get("range"));
          await discardResponseBody(response);
          if (next !== null && next > offset) {
            offset = Math.min(next, size);
            failures = 0;
            continue;
          }
          // Google answered without confirming new bytes; ask how much it has via status query.
          error = new DriveApiError("unavailable");
        } else {
          error = await driveErrorFromResponse(userId, response);
        }
      }

      const finalError = error ?? new DriveApiError("failed");
      if (!isRetryableDriveError(finalError) || failures >= MAX_CHUNK_ATTEMPTS - 1) {
        throw finalError;
      }
      failures += 1;
      await sleep(retryDelay(failures, finalError.retryAfterMs));

      try {
        const status = await queryUploadStatus(sessionUrl, size, offset);
        if (status.done) return { id: status.id };
        if (status.offset > offset) {
          offset = status.offset;
          failures = 0;
        }
      } catch (statusError) {
        if (!isRetryableDriveError(statusError)) throw statusError;
      }
    }

    // Every byte was acknowledged with 308 but no final 200 arrived; confirm completion.
    const finalStatus = await queryUploadStatus(sessionUrl, size, offset);
    if (finalStatus.done) return { id: finalStatus.id };
    throw new DriveApiError("failed");
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** Streams a file (or a byte range of it) from the user's Drive. Returns the upstream response. */
export async function downloadDriveFile(
  userId: string,
  fileId: string,
  range?: { start: number; end: number },
): Promise<Response> {
  const url = `${driveApiBase()}/files/${encodeURIComponent(fileId)}?${new URLSearchParams({
    alt: "media",
    supportsAllDrives: "true",
  })}`;
  const headers = new Headers();
  if (range) headers.set("Range", `bytes=${range.start}-${range.end}`);

  return withDriveRetry(async () => {
    const response = await authorizedFetch(userId, url, { method: "GET", headers });
    if (response.ok) return response; // 200 full file or 206 partial content
    throw await driveErrorFromResponse(userId, response);
  });
}

/** Deletes a file from the user's Drive. A file that is already gone counts as deleted. */
export async function deleteDriveFile(userId: string, fileId: string): Promise<void> {
  const url = `${driveApiBase()}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`;
  await withDriveRetry(async () => {
    const response = await authorizedFetch(userId, url, { method: "DELETE" });
    if (response.status === 404) {
      await discardResponseBody(response);
      return;
    }
    if (!response.ok) throw await driveErrorFromResponse(userId, response);
    await discardResponseBody(response);
  });
}
