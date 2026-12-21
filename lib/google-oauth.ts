import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export const GOOGLE_OAUTH_COOKIE = "clipnest_oauth";
export const GOOGLE_OAUTH_COOKIE_PATH = "/api/auth/google";
export const GOOGLE_OAUTH_COOKIE_MAX_AGE = 10 * 60;

export type GoogleOAuthCookie = {
  state: string;
  verifier: string;
  redirectUri: string;
  next: string;
};

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}

export function getRequestOrigin(request: NextRequest): string {
  const appUrl = process.env.CLIPNEST_APP_URL?.trim().replace(/\/+$/, "");
  if (appUrl) return appUrl;

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host");
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (host) {
    const proto = forwardedProto || (request.nextUrl.protocol === "https:" ? "https" : "http");
    return `${proto}://${host}`;
  }
  return request.nextUrl.origin;
}

export function getGoogleRedirectUri(request: NextRequest): string {
  const explicit = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  return `${getRequestOrigin(request)}/api/auth/google/callback`;
}

export function createGoogleOAuthRequest(request: NextRequest, next: string): {
  url: URL;
  cookie: GoogleOAuthCookie;
  cookieValue: string;
} {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const redirectUri = getGoogleRedirectUri(request);

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  url.searchParams.set("access_type", "online");

  const cookie: GoogleOAuthCookie = { state, verifier, redirectUri, next };
  return {
    url,
    cookie,
    cookieValue: Buffer.from(JSON.stringify(cookie), "utf8").toString("base64url"),
  };
}

export function parseGoogleOAuthCookie(value: string | undefined): GoogleOAuthCookie | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<GoogleOAuthCookie>;
    if (
      typeof parsed.state !== "string" ||
      typeof parsed.verifier !== "string" ||
      typeof parsed.redirectUri !== "string" ||
      typeof parsed.next !== "string"
    ) {
      return null;
    }
    return {
      state: parsed.state,
      verifier: parsed.verifier,
      redirectUri: parsed.redirectUri,
      next: parsed.next,
    };
  } catch {
    return null;
  }
}

export function safeStateEqual(a: string, b: string): boolean {
  const first = Buffer.from(a, "utf8");
  const second = Buffer.from(b, "utf8");
  return first.length === second.length && timingSafeEqual(first, second);
}
