export type DriveNoticeCode =
  | "connected"
  | "not_configured"
  | "token_key_missing"
  | "cancelled"
  | "failed"
  | "expired"
  | "no_refresh"
  | "unverified"
  | "account_in_use"
  | "account_mismatch"
  | "folder_failed";

export type DriveNotice = {
  code: string;
  tone: "success" | "error";
  text: string;
};

const NOTICES: Record<DriveNoticeCode, { tone: "success" | "error"; text: string }> = {
  connected: {
    tone: "success",
    text: "Google Drive is connected. New recordings are saved there, and your existing recordings are being moved over automatically.",
  },
  not_configured: {
    tone: "error",
    text: "Google Drive storage isn't set up on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, enable the Google Drive API, and add the Drive callback URI in Google Cloud.",
  },
  token_key_missing: {
    tone: "error",
    text: "Google Drive storage needs CLIPNEST_TOKEN_KEY on the server — a random 32-byte base64 key, for example from `openssl rand -base64 32`. Restart Clipnest after adding it.",
  },
  cancelled: { tone: "error", text: "Google Drive connection was cancelled." },
  failed: { tone: "error", text: "Google Drive couldn't be connected. Please try again." },
  expired: {
    tone: "error",
    text: "That Google Drive connection link expired. Please try again.",
  },
  no_refresh: {
    tone: "error",
    text: "Google didn't return long-lived Drive access. Remove Clipnest from your Google Account permissions, then connect again and approve access.",
  },
  unverified: {
    tone: "error",
    text: "Google couldn't confirm the email address on that account, so Drive wasn't connected.",
  },
  account_in_use: {
    tone: "error",
    text: "That Google account is already connected to a different Clipnest account.",
  },
  account_mismatch: {
    tone: "error",
    text: "This library already stores recordings in a different Google Drive account. Reconnect that account to continue.",
  },
  folder_failed: {
    tone: "error",
    text: "Clipnest couldn't create its folder in your Google Drive. Please try again.",
  },
};

export function driveNoticeFor(code: string | null | undefined): DriveNotice | null {
  if (!code) return null;
  const notice = NOTICES[code as DriveNoticeCode];
  if (!notice) return null;
  return { code: String(code), ...notice };
}

/** Adds a display-only `drive` query parameter while keeping the path local and its hash intact. */
export function withDriveNotice(path: string, code: DriveNoticeCode): string {
  const hashIndex = path.indexOf("#");
  const beforeHash = hashIndex >= 0 ? path.slice(0, hashIndex) : path;
  const hash = hashIndex >= 0 ? path.slice(hashIndex) : "";
  const separator = beforeHash.includes("?") ? "&" : "?";
  return `${beforeHash}${separator}drive=${encodeURIComponent(code)}${hash}`;
}
