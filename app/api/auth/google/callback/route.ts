import { NextResponse, type NextRequest } from "next/server";
import {
  AuthError,
  isSecureRequest,
  loginWithGoogle,
  normalizeEmail,
  normalizeName,
  safeNextPath,
  setSessionCookie,
} from "@/lib/auth";
import {
  getRequestOrigin,
  GOOGLE_OAUTH_COOKIE,
  GOOGLE_OAUTH_COOKIE_PATH,
  googleTokenUrl,
  googleUserInfoUrl,
  isGoogleOAuthConfigured,
  parseGoogleOAuthCookie,
  safeStateEqual,
} from "@/lib/google-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type GoogleProfile = {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  picture?: unknown;
};

function clearOAuthCookie(response: NextResponse, request: NextRequest): NextResponse {
  response.cookies.set(GOOGLE_OAUTH_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(request),
    path: GOOGLE_OAUTH_COOKIE_PATH,
    maxAge: 0,
  });
  return response;
}

function fail(request: NextRequest, code: string): NextResponse {
  const response = NextResponse.redirect(new URL(`/login?error=${code}`, getRequestOrigin(request)));
  return clearOAuthCookie(response, request);
}

export async function GET(request: NextRequest) {
  if (!isGoogleOAuthConfigured()) return fail(request, "google_not_configured");

  const params = request.nextUrl.searchParams;
  const googleError = params.get("error");
  if (googleError) return fail(request, googleError === "access_denied" ? "google_cancelled" : "google_failed");

  const code = params.get("code");
  const state = params.get("state");
  const saved = parseGoogleOAuthCookie(request.cookies.get(GOOGLE_OAUTH_COOKIE)?.value);
  if (!code || !state || !saved || !safeStateEqual(state, saved.state)) {
    return fail(request, "google_expired");
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";

  let profile: GoogleProfile;
  try {
    const tokenResponse = await fetch(googleTokenUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: saved.redirectUri,
        grant_type: "authorization_code",
        code_verifier: saved.verifier,
      }),
      cache: "no-store",
    });
    if (!tokenResponse.ok) {
      console.error("Google token exchange failed:", tokenResponse.status, await tokenResponse.text());
      return fail(request, "google_failed");
    }
    const tokenPayload = (await tokenResponse.json()) as { access_token?: unknown };
    if (typeof tokenPayload.access_token !== "string") return fail(request, "google_failed");

    const profileResponse = await fetch(googleUserInfoUrl(), {
      headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
      cache: "no-store",
    });
    if (!profileResponse.ok) {
      console.error("Google profile request failed:", profileResponse.status);
      return fail(request, "google_failed");
    }
    profile = (await profileResponse.json()) as GoogleProfile;
  } catch (error) {
    console.error("Google sign-in request failed:", error);
    return fail(request, "google_failed");
  }

  if (profile.email_verified !== true && profile.email_verified !== "true") {
    return fail(request, "google_unverified");
  }
  if (typeof profile.sub !== "string" || !profile.sub) return fail(request, "google_failed");

  const email = normalizeEmail(profile.email);
  if (!email) return fail(request, "google_failed");

  const name =
    normalizeName(profile.name) ??
    normalizeName(email.split("@")[0]?.replace(/[._-]+/g, " ")) ??
    "Clipnest user";
  const picture =
    typeof profile.picture === "string" && /^https?:\/\//.test(profile.picture)
      ? profile.picture
      : null;

  try {
    const { token } = await loginWithGoogle({ sub: profile.sub, email, name, picture });
    const destination = safeNextPath(saved.next);
    const response = NextResponse.redirect(new URL(destination, getRequestOrigin(request)));
    setSessionCookie(response, token, request);
    return clearOAuthCookie(response, request);
  } catch (error) {
    if (error instanceof AuthError) {
      return fail(
        request,
        error.code === "google_drive_conflict" ? "google_drive_conflict" : "google_account_conflict",
      );
    }
    console.error("Google account sign-in failed:", error);
    return fail(request, "google_failed");
  }
}
