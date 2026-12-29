export type DriveErrorCode =
  | "not_configured"
  | "not_connected"
  | "needs_reconnect"
  | "quota"
  | "rate_limited"
  | "not_found"
  | "forbidden"
  | "unavailable"
  | "failed";

export const DRIVE_ERROR_MESSAGES: Record<DriveErrorCode, string> = {
  not_configured:
    "Google Drive storage isn't configured on this server yet. Add the Google OAuth credentials and CLIPNEST_TOKEN_KEY, then restart Clipnest.",
  not_connected: "Connect Google Drive before saving recordings.",
  needs_reconnect:
    "Your Google Drive connection needs to be renewed. Reconnect Google Drive and try again.",
  quota:
    "Your Google Drive is full. Free up space or connect a Google account with more storage, then try again.",
  rate_limited: "Google Drive is busy right now. Please try again in a moment.",
  not_found: "That file is no longer in Google Drive.",
  forbidden: "Google Drive didn't allow that action. Reconnect Google Drive and try again.",
  unavailable: "Google Drive couldn't be reached right now. Check your connection and try again.",
  failed: "Google Drive couldn't complete that request. Please try again.",
};

const DRIVE_ERROR_HTTP_STATUS: Record<DriveErrorCode, number> = {
  not_configured: 503,
  not_connected: 409,
  needs_reconnect: 409,
  quota: 507,
  rate_limited: 503,
  not_found: 404,
  forbidden: 403,
  unavailable: 502,
  failed: 502,
};

export class DriveApiError extends Error {
  readonly code: DriveErrorCode;
  readonly httpStatus: number;
  readonly retryAfterMs: number | null;
  readonly upstreamStatus: number | null;
  readonly detail: string | null;

  constructor(
    code: DriveErrorCode,
    options: {
      message?: string;
      retryAfterMs?: number | null;
      upstreamStatus?: number | null;
      detail?: string | null;
    } = {},
  ) {
    super(options.message ?? DRIVE_ERROR_MESSAGES[code]);
    this.name = "DriveApiError";
    this.code = code;
    this.httpStatus = DRIVE_ERROR_HTTP_STATUS[code];
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.upstreamStatus = options.upstreamStatus ?? null;
    this.detail = options.detail ?? null;
  }
}

export function isDriveApiError(error: unknown): error is DriveApiError {
  return error instanceof DriveApiError;
}
