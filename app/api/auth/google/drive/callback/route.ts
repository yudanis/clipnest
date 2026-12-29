import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, isSecureRequest, normalizeEmail, safeNextPath } from "@/lib/auth";
import {
  checkDriveLinkAllowed,
  getDriveSetupMissing,
  saveDriveConnection,
} from "@/lib/drive-connections";
import { DriveApiError } from "@/lib/drive-errors";
import { driveErrorResponse } from "@/lib/drive-http";
import { startDriveMigration } from "@/lib/drive-migration";
import { withDriveNotice, type DriveNoticeCode } from "@/lib/drive-notices";
import { findOrCreateClipnestFolder } from "@/lib/google-drive";
import {
  exchangeGoogleAuthorizationCode,
  getRequestOrigin,
  GOOGLE_DRIVE_OAUTH_COOKIE,
  GOOGLE_DRIVE_OAUTH_COOKIE_MAX_AGE,
  GOOGLE_DRIVE_OAUTH_COOKIE_PATH,
  googleUserInfoUrl,
  parseGoogleOAuthCookie,
  safeStateEqual,
} from "@/lib/google-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request);
  const saved = parseGoogleOAuthCookie(request.cookies.get(GOOGLE_DRIVE_OAUTH_COOKIE)?.value);
  const fallbackNext = safeNextPath(saved?.next ?? "/");

  const clearCookie = (response: NextResponse): NextResponse => {
    response.cookies.set(GOOGLE_DRIVE_OAUTH_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureRequest(request),
      path: GOOGLE_DRIVE_OAUTH_COOKIE_PATH,
      maxAge: 0,
    });
    return response;
  };
  const fail = (next: string, code: DriveNoticeCode): NextResponse =>
    clearCookie(NextResponse.redirect(new URL(withDriveNotice(next, code), origin)));

  const user = await getCurrentUser();
  if (!user) {
    const destination = `/login?next=${encodeURIComponent(safeNextPath(fallbackNext))}`;
    return clearCookie(NextResponse.redirect(new URL(destination, origin)));
  }

  const missing = getDriveSetupMissing();
  if (missing.includes("google_oauth")) return fail(fallbackNext, "not_configured");
  if (missing.includes("token_key")) return fail(fallbackNext, "token_key_missing");

  const params = request.nextUrl.searchParams;
  const googleError = params.get("error");
  if (googleError) {
    return fail(
      fallbackNext,
      googleError === "access_denied" ? "cancelled" : "failed",
    );
  }

  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state || !saved || !safeStateEqual(state, saved.state)) {
    return fail(fallbackNext, "expired");
  }
  const next = safeNextPath(saved.next);

  const exchanged = await exchangeGoogleAuthorizationCode({
    code,
    redirectUri: saved.redirectUri,
    codeVerifier: saved.verifier,
  });
  if (!exchanged.ok) {
    console.error(
      "Google Drive token exchange failed:",
      exchanged.status,
      exchanged.error ?? "",
      exchanged.description ?? "",
    );
    return fail(next, "failed");
  }
  const refreshToken = exchanged.tokens.refreshToken;
  if (!refreshToken) return fail(next, "no_refresh");
  const accessToken = exchanged.tokens.accessToken;

  let profile: { sub?: unknown; email?: unknown; email_verified?: unknown };
  try {
    const profileResponse = await fetch(googleUserInfoUrl(), {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (!profileResponse.ok) {
      console.error("Google profile request failed:", profileResponse.status);
      return fail(next, "failed");
    }
    profile = (await profileResponse.json()) as typeof profile;
  } catch (error) {
    console.error("Google profile request failed:", error);
    return fail(next, "failed");
  }

  if (profile.email_verified !== true && profile.email_verified !== "true") {
    return fail(next, "unverified");
  }
  if (typeof profile.sub !== "string" || !profile.sub) return fail(next, "failed");
  const googleSub = profile.sub;
  const googleEmail = normalizeEmail(profile.email);

  const conflict = checkDriveLinkAllowed(user.id, googleSub);
  if (conflict) {
    return fail(next, conflict === "drive_account_in_use" ? "account_in_use" : "account_mismatch");
  }

  let folder: { id: string };
  try {
    folder = await findOrCreateClipnestFolder(accessToken);
  } catch (error) {
    console.error(
      "Could not create the Clipnest folder in Google Drive:",
      error instanceof DriveApiError ? error.detail ?? error.message : error,
    );
    if (error instanceof DriveApiError && error.code === "needs_reconnect") {
      // Should not happen with a freshly issued token, but keep the response sensible.
      return fail(next, "failed");
    }
    return fail(next, "folder_failed");
  }

  try {
    saveDriveConnection({
      userId: user.id,
      googleSub,
      googleEmail,
      refreshToken,
      accessToken,
      expiresInSeconds: exchanged.tokens.expiresInSeconds,
      folderId: folder.id,
    });
  } catch (error) {
    console.error("Failed to save the Google Drive connection:", error);
    if (error instanceof DriveApiError) return driveErrorResponse(error);
    return fail(next, "failed");
  }

  // Existing local recordings start moving to Drive right away in the background.
  startDriveMigration(user.id);
  return clearCookie(NextResponse.redirect(new URL(withDriveNotice(next, "connected"), origin)));
}
