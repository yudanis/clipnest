import { db } from "./db";
import { DriveApiError } from "./drive-errors";
import {
  isGoogleOAuthConfigured,
  refreshGoogleAccessToken,
} from "./google-oauth";
import { decryptToken, encryptToken, isTokenKeyConfigured } from "./token-crypto";
import type {
  DriveMigrationState,
  DriveSetupIssue,
  DriveStatus,
} from "./types";

export type DriveConnectionRow = {
  user_id: string;
  google_sub: string;
  google_email: string | null;
  refresh_token_enc: string;
  access_token_enc: string | null;
  access_token_expires_at: string | null;
  folder_id: string | null;
  status: string;
  last_error: string | null;
  migration_status: string;
  migration_error: string | null;
  migration_started_at: string | null;
  migration_finished_at: string | null;
  connected_at: string;
  updated_at: string;
};

export type DriveLinkConflict = "drive_account_in_use" | "drive_account_mismatch";

const MIGRATION_STATES: DriveMigrationState[] = ["idle", "running", "completed", "error"];

export function getDriveSetupMissing(): DriveSetupIssue[] {
  const missing: DriveSetupIssue[] = [];
  if (!isGoogleOAuthConfigured()) missing.push("google_oauth");
  if (!isTokenKeyConfigured()) missing.push("token_key");
  return missing;
}

export function isDriveConfigured(): boolean {
  return getDriveSetupMissing().length === 0;
}

export function getDriveConnection(userId: string): DriveConnectionRow | null {
  const row = db
    .prepare("SELECT * FROM drive_connections WHERE user_id = ?")
    .get(userId) as DriveConnectionRow | undefined;
  return row ?? null;
}

export function getDriveStatus(userId: string): DriveStatus {
  const connection = getDriveConnection(userId);
  const counts = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN storage_provider = 'drive' THEN 1 ELSE 0 END), 0) AS driveVideos,
         COALESCE(SUM(CASE WHEN storage_provider = 'local' THEN 1 ELSE 0 END), 0) AS localVideos,
         COALESCE(SUM(CASE
           WHEN storage_provider = 'drive'
             AND thumbnail_filename IS NOT NULL
             AND (drive_thumbnail_file_id IS NULL OR drive_thumbnail_file_id = '')
           THEN 1 ELSE 0 END), 0) AS pendingThumbnails
       FROM videos
       WHERE user_id = ?`,
    )
    .get(userId) as {
    total: number;
    driveVideos: number;
    localVideos: number;
    pendingThumbnails: number;
  };

  const missingSetup = getDriveSetupMissing();
  const rawState = connection?.migration_status as DriveMigrationState | undefined;
  const state: DriveMigrationState =
    rawState && MIGRATION_STATES.includes(rawState) ? rawState : "idle";

  return {
    configured: missingSetup.length === 0,
    missingSetup,
    connected: Boolean(connection && connection.status === "connected"),
    needsReconnect: Boolean(connection && connection.status !== "connected"),
    googleEmail: connection?.google_email ?? null,
    migration: {
      state: connection ? state : "idle",
      error: connection?.migration_error ?? null,
      total: counts.total,
      driveVideos: counts.driveVideos,
      localVideos: counts.localVideos,
      pendingThumbnails: counts.pendingThumbnails,
    },
  };
}

/**
 * Ensures the same Google account isn't used by two Clipnest accounts, and prevents swapping
 * Drive accounts once recordings already live in the connected Drive.
 */
export function checkDriveLinkAllowed(userId: string, googleSub: string): DriveLinkConflict | null {
  const otherConnection = db
    .prepare("SELECT user_id FROM drive_connections WHERE google_sub = ? AND user_id <> ?")
    .get(googleSub, userId) as { user_id: string } | undefined;
  if (otherConnection) return "drive_account_in_use";

  const googleLoginUser = db
    .prepare("SELECT id FROM users WHERE google_sub = ? AND id <> ?")
    .get(googleSub, userId) as { id: string } | undefined;
  if (googleLoginUser) return "drive_account_in_use";

  const existing = getDriveConnection(userId);
  if (existing && existing.google_sub !== googleSub) {
    const stored = db
      .prepare(
        `SELECT COUNT(*) AS count FROM videos
         WHERE user_id = ?
           AND (storage_provider = 'drive' OR drive_file_id IS NOT NULL OR drive_thumbnail_file_id IS NOT NULL)`,
      )
      .get(userId) as { count: number };
    if (stored.count > 0) return "drive_account_mismatch";
  }

  return null;
}

export function saveDriveConnection(input: {
  userId: string;
  googleSub: string;
  googleEmail: string | null;
  refreshToken: string;
  accessToken: string;
  expiresInSeconds: number;
  folderId: string;
}): void {
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + input.expiresInSeconds * 1000).toISOString();
  const refreshEnc = encryptToken(input.refreshToken);
  const accessEnc = encryptToken(input.accessToken);

  db.prepare(
    `INSERT INTO drive_connections
       (user_id, google_sub, google_email, refresh_token_enc, access_token_enc,
        access_token_expires_at, folder_id, status, last_error, migration_status,
        migration_error, migration_started_at, migration_finished_at, connected_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'connected', NULL, 'running', NULL, ?, NULL, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       google_sub = excluded.google_sub,
       google_email = excluded.google_email,
       refresh_token_enc = excluded.refresh_token_enc,
       access_token_enc = excluded.access_token_enc,
       access_token_expires_at = excluded.access_token_expires_at,
       folder_id = excluded.folder_id,
       status = 'connected',
       last_error = NULL,
       migration_status = 'running',
       migration_error = NULL,
       migration_started_at = excluded.migration_started_at,
       migration_finished_at = NULL,
       updated_at = excluded.updated_at`,
  ).run(
    input.userId,
    input.googleSub,
    input.googleEmail,
    refreshEnc,
    accessEnc,
    expiresAt,
    input.folderId,
    nowIso,
    nowIso,
    nowIso,
  );
}

export function setDriveFolderId(userId: string, folderId: string): void {
  db.prepare(
    "UPDATE drive_connections SET folder_id = ?, updated_at = ? WHERE user_id = ?",
  ).run(folderId, new Date().toISOString(), userId);
}

export function setDriveNeedsReconnect(userId: string, message: string): void {
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE drive_connections
     SET status = 'needs_reconnect',
         last_error = ?,
         updated_at = ?,
         migration_status = CASE WHEN migration_status = 'running' THEN 'error' ELSE migration_status END,
         migration_error = CASE WHEN migration_status = 'running' THEN ? ELSE migration_error END,
         migration_finished_at = CASE WHEN migration_status = 'running' THEN ? ELSE migration_finished_at END
     WHERE user_id = ?`,
  ).run(message, now, message, now, userId);
}

export function setMigrationState(
  userId: string,
  state: "running" | "completed" | "error",
  error?: string | null,
): void {
  const now = new Date().toISOString();
  if (state === "running") {
    db.prepare(
      `UPDATE drive_connections
       SET migration_status = 'running',
           migration_error = NULL,
           migration_started_at = CASE
             WHEN migration_status = 'running' THEN COALESCE(migration_started_at, ?)
             ELSE ?
           END,
           migration_finished_at = NULL,
           updated_at = ?
       WHERE user_id = ?`,
    ).run(now, now, now, userId);
    return;
  }
  if (state === "completed") {
    db.prepare(
      `UPDATE drive_connections
       SET migration_status = 'completed',
           migration_error = NULL,
           migration_finished_at = ?,
           updated_at = ?
       WHERE user_id = ?`,
    ).run(now, now, userId);
    return;
  }
  db.prepare(
    `UPDATE drive_connections
     SET migration_status = 'error',
         migration_error = ?,
         migration_finished_at = ?,
         updated_at = ?
     WHERE user_id = ?`,
  ).run(error ?? "Moving recordings to Google Drive did not finish.", now, now, userId);
}

const refreshInFlight = new Map<string, Promise<string>>();

async function refreshAccessToken(
  userId: string,
  connection: DriveConnectionRow,
): Promise<string> {
  let refreshToken: string;
  try {
    refreshToken = decryptToken(connection.refresh_token_enc);
  } catch (error) {
    console.error("Could not decrypt a stored Google Drive refresh token:", error);
    setDriveNeedsReconnect(
      userId,
      "Your saved Google Drive authorization can't be read anymore. Reconnect Google Drive to continue.",
    );
    throw new DriveApiError("needs_reconnect");
  }

  const result = await refreshGoogleAccessToken(refreshToken);
  if (!result.ok) {
    if (result.error === "invalid_grant" || result.error === "unauthorized_client") {
      setDriveNeedsReconnect(
        userId,
        "Google Drive access was revoked or expired. Reconnect Google Drive to continue.",
      );
      throw new DriveApiError("needs_reconnect");
    }
    console.error(
      "Google access token refresh failed:",
      result.status,
      result.error ?? "",
      result.description ?? "",
    );
    if (result.error === "network_error" || result.status >= 500 || result.status === 429) {
      throw new DriveApiError("unavailable");
    }
    throw new DriveApiError("failed");
  }

  let accessTokenEnc: string;
  try {
    accessTokenEnc = encryptToken(result.tokens.accessToken);
  } catch (error) {
    console.error("Could not encrypt a refreshed Google Drive access token:", error);
    throw new DriveApiError("not_configured");
  }

  const expiresAt = new Date(Date.now() + result.tokens.expiresInSeconds * 1000).toISOString();
  const update = db
    .prepare(
      `UPDATE drive_connections
       SET access_token_enc = ?, access_token_expires_at = ?, status = 'connected',
           last_error = NULL, updated_at = ?
       WHERE user_id = ? AND refresh_token_enc = ?`,
    )
    .run(accessTokenEnc, expiresAt, new Date().toISOString(), userId, connection.refresh_token_enc);
  if (update.changes === 0) {
    // The connection was replaced while this refresh was in flight.
    throw new DriveApiError("failed", {
      message: "Your Google Drive connection changed. Please try again.",
    });
  }
  return result.tokens.accessToken;
}

export async function getDriveAccessToken(
  userId: string,
  options: { forceRefresh?: boolean } = {},
): Promise<string> {
  const connection = getDriveConnection(userId);
  if (!connection) throw new DriveApiError("not_connected");
  if (connection.status !== "connected") {
    throw new DriveApiError("needs_reconnect", {
      message: connection.last_error || undefined,
    });
  }

  if (
    !options.forceRefresh &&
    connection.access_token_enc &&
    connection.access_token_expires_at
  ) {
    const expiresAt = Date.parse(connection.access_token_expires_at);
    if (Number.isFinite(expiresAt) && expiresAt > Date.now() + 60_000) {
      try {
        return decryptToken(connection.access_token_enc);
      } catch (error) {
        // A malformed cached access token shouldn't block refreshing it from the refresh token.
        console.error("Could not decrypt a cached Google Drive access token:", error);
      }
    }
  }

  const pending = refreshInFlight.get(userId);
  if (pending) return pending;

  if (!isTokenKeyConfigured()) throw new DriveApiError("not_configured");

  const task = refreshAccessToken(userId, connection).finally(() => {
    if (refreshInFlight.get(userId) === task) refreshInFlight.delete(userId);
  });
  refreshInFlight.set(userId, task);
  return task;
}
