import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export const GOOGLE_OAUTH_COOKIE = "clipnest_oauth";
export const GOOGLE_OAUTH_COOKIE_PATH = "/api/auth/google";
export const GOOGLE_OAUTH_COOKIE_MAX_AGE = 10 * 60;

export const GOOGLE_DRIVE_OAUTH_COOKIE = "clipnest_drive_oauth";
export const GOOGLE_DRIVE_OAUTH_COOKIE_PATH = "/api/auth/google/drive";
export const GOOGLE_DRIVE_OAUTH_COOKIE_MAX_AGE = 10 * 60;
export const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

export type GoogleOAuthCookie = {
  state: string;
  verifier: string;
  redirectUri: string;
  next: string;
};

// The endpoint getters read the environment on every call so the values can be overridden for
// tests or a local proxy without reloading the module.
export function googleAuthUrl(): string {
  return process.env.GOOGLE_AUTH_URL?.trim() || "https://accounts.google.com/o/oauth2/v2/auth";
}

export function googleTokenUrl(): string {
  return process.env.GOOGLE_TOKEN_URL?.trim() || "https://oauth2.googleapis.com/token";
}

export function googleUserInfoUrl(): string {
  return (
    process.env.GOOGLE_USERINFO_URL?.trim() || "https://openidconnect.googleapis.com/v1/userinfo"
  );
}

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

export function getGoogleDriveRedirectUri(request: NextRequest): string {
  const explicit = process.env.GOOGLE_DRIVE_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  return `${getRequestOrigin(request)}/api/auth/google/drive/callback`;
}

function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

function encodeOAuthCookie(cookie: GoogleOAuthCookie): string {
  return Buffer.from(JSON.stringify(cookie), "utf8").toString("base64url");
}

export function createGoogleOAuthRequest(request: NextRequest, next: string): {
  url: URL;
  cookie: GoogleOAuthCookie;
  cookieValue: string;
} {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const state = randomBytes(24).toString("base64url");
  const { verifier, challenge } = createPkcePair();
  const redirectUri = getGoogleRedirectUri(request);

  const url = new URL(googleAuthUrl());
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
  return { url, cookie, cookieValue: encodeOAuthCookie(cookie) };
}

/** Separate flow from sign-in: asks for offline access and the least-privilege Drive scope. */
export function createGoogleDriveOAuthRequest(request: NextRequest, next: string): {
  url: URL;
  cookie: GoogleOAuthCookie;
  cookieValue: string;
} {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const state = randomBytes(24).toString("base64url");
  const { verifier, challenge } = createPkcePair();
  const redirectUri = getGoogleDriveRedirectUri(request);

  const url = new URL(googleAuthUrl());
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", `openid email profile ${GOOGLE_DRIVE_SCOPE}`);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  // select_account lets email/password users pick which Google account to store videos in;
  // consent guarantees Google issues a refresh token that Clipnest can store encrypted.
  url.searchParams.set("prompt", "select_account consent");
  url.searchParams.set("access_type", "offline");

  const cookie: GoogleOAuthCookie = { state, verifier, redirectUri, next };
  return { url, cookie, cookieValue: encodeOAuthCookie(cookie) };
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

type GoogleTokenPayload = {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
  error?: unknown;
  error_description?: unknown;
};

export type GoogleTokenResult =
  | {
      ok: true;
      tokens: {
        accessToken: string;
        refreshToken: string | null;
        expiresInSeconds: number;
        scope: string | null;
      };
    }
  | { ok: false; status: number; error: string | null; description: string | null };

function parseTokenPayload(
  response: Response,
  payload: GoogleTokenPayload,
): GoogleTokenResult {
  if (!response.ok || typeof payload.access_token !== "string" || !payload.access_token) {
    return {
      ok: false,
      status: response.status,
      error: typeof payload.error === "string" ? payload.error : null,
      description: typeof payload.error_description === "string" ? payload.error_description : null,
    };
  }
  const expiresIn = Number(payload.expires_in);
  return {
    ok: true,
    tokens: {
      accessToken: payload.access_token,
      refreshToken:
        typeof payload.refresh_token === "string" && payload.refresh_token
          ? payload.refresh_token
          : null,
      expiresInSeconds: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600,
      scope: typeof payload.scope === "string" ? payload.scope : null,
    },
  };
}

export async function exchangeGoogleAuthorizationCode(input: {
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<GoogleTokenResult> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  try {
    const response = await fetch(googleTokenUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: input.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: input.redirectUri,
        grant_type: "authorization_code",
        code_verifier: input.codeVerifier,
      }),
      cache: "no-store",
    });
    let payload: GoogleTokenPayload = {};
    try {
      payload = (await response.json()) as GoogleTokenPayload;
    } catch {
      payload = {};
    }
    return parseTokenPayload(response, payload);
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: "network_error",
      description: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function refreshGoogleAccessToken(refreshToken: string): Promise<GoogleTokenResult> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  try {
    const response = await fetch(googleTokenUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      cache: "no-store",
    });
    let payload: GoogleTokenPayload = {};
    try {
      payload = (await response.json()) as GoogleTokenPayload;
    } catch {
      payload = {};
    }
    return parseTokenPayload(response, payload);
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: "network_error",
      description: error instanceof Error ? error.message : String(error),
    };
  }
}
