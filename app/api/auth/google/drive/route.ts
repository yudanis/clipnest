import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, isSecureRequest, safeNextPath } from "@/lib/auth";
import { getDriveSetupMissing } from "@/lib/drive-connections";
import { withDriveNotice } from "@/lib/drive-notices";
import {
  createGoogleDriveOAuthRequest,
  getRequestOrigin,
  GOOGLE_DRIVE_OAUTH_COOKIE,
  GOOGLE_DRIVE_OAUTH_COOKIE_MAX_AGE,
  GOOGLE_DRIVE_OAUTH_COOKIE_PATH,
} from "@/lib/google-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request);
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(
      new URL(`/login?next=${encodeURIComponent(next)}`, origin),
    );
  }

  const missing = getDriveSetupMissing();
  if (missing.includes("google_oauth")) {
    return NextResponse.redirect(new URL(withDriveNotice(next, "not_configured"), origin));
  }
  if (missing.includes("token_key")) {
    return NextResponse.redirect(new URL(withDriveNotice(next, "token_key_missing"), origin));
  }

  const { url, cookieValue } = createGoogleDriveOAuthRequest(request, next);
  const response = NextResponse.redirect(url);
  response.cookies.set(GOOGLE_DRIVE_OAUTH_COOKIE, cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(request),
    path: GOOGLE_DRIVE_OAUTH_COOKIE_PATH,
    maxAge: GOOGLE_DRIVE_OAUTH_COOKIE_MAX_AGE,
  });
  return response;
}
