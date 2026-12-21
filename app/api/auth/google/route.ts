import { NextResponse, type NextRequest } from "next/server";
import { isSecureRequest, safeNextPath } from "@/lib/auth";
import {
  createGoogleOAuthRequest,
  getRequestOrigin,
  GOOGLE_OAUTH_COOKIE,
  GOOGLE_OAUTH_COOKIE_MAX_AGE,
  GOOGLE_OAUTH_COOKIE_PATH,
  isGoogleOAuthConfigured,
} from "@/lib/google-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/login?error=google_not_configured", getRequestOrigin(request)),
    );
  }

  const next = safeNextPath(request.nextUrl.searchParams.get("next"));
  const { url, cookieValue } = createGoogleOAuthRequest(request, next);
  const response = NextResponse.redirect(url);
  response.cookies.set(GOOGLE_OAUTH_COOKIE, cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(request),
    path: GOOGLE_OAUTH_COOKIE_PATH,
    maxAge: GOOGLE_OAUTH_COOKIE_MAX_AGE,
  });
  return response;
}
