import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { createId } from "./videos";
import type { PublicUser } from "./types";

export const SESSION_COOKIE = "clipnest_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const NAME_MAX_LENGTH = 80;
const EMAIL_MAX_LENGTH = 254;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 200;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;

type UserRow = {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  google_sub: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
};

export class AuthError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 400, code = "auth_error") {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
}

function mapUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    avatarUrl: row.avatar_url,
  };
}

function scryptAsync(password: string, salt: Buffer, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, SCRYPT_OPTIONS, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH);
  return [
    "scrypt",
    SCRYPT_OPTIONS.N,
    SCRYPT_OPTIONS.r,
    SCRYPT_OPTIONS.p,
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const [, nRaw, rRaw, pRaw, saltRaw, hashRaw] = parts;
  const N = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (N !== SCRYPT_OPTIONS.N || r !== SCRYPT_OPTIONS.r || p !== SCRYPT_OPTIONS.p) return false;

  try {
    const salt = Buffer.from(saltRaw, "base64url");
    const expected = Buffer.from(hashRaw, "base64url");
    if (salt.length === 0 || expected.length !== SCRYPT_KEY_LENGTH) return false;
    const actual = await scryptAsync(password, salt, expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > EMAIL_MAX_LENGTH) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function normalizeName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim().slice(0, NAME_MAX_LENGTH);
  return name.length > 0 ? name : null;
}

export function passwordProblem(value: unknown): string | null {
  if (typeof value !== "string") return "Enter a password.";
  if (value.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters for your password.`;
  }
  if (value.length > PASSWORD_MAX_LENGTH) {
    return `Keep your password under ${PASSWORD_MAX_LENGTH} characters.`;
  }
  return null;
}

/** Only allow redirects to local paths after signing in. */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string") return "/";
  const next = value.trim();
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  if (/[\u0000-\u001f\u007f]/.test(next)) return "/";
  const pathname = next.split(/[?#]/, 1)[0];
  if (pathname === "/login" || pathname === "/register") return "/";
  return next;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function claimLegacyLibraryIfFirstUser(userId: string): void {
  const existing = db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
  // Called right after inserting this account, inside the same transaction: count === 1 means
  // this is the very first user on the server. Later accounts start with an empty library.
  if (existing.count !== 1) return;

  db.prepare("UPDATE videos SET user_id = ? WHERE user_id IS NULL").run(userId);
  db.prepare(
    `UPDATE comments
     SET user_id = ?
     WHERE user_id IS NULL
       AND video_id IN (SELECT id FROM videos WHERE user_id = ?)`,
  ).run(userId, userId);
}

function isUniqueConstraint(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    String((error as { code?: unknown }).code).startsWith("SQLITE_CONSTRAINT")
  );
}

export function createSession(userId: string): string {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000).toISOString();

  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now.toISOString());
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
  ).run(hashToken(token), userId, expiresAt, now.toISOString());
  return token;
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: PublicUser; token: string }> {
  const passwordHash = await hashPassword(input.password);
  const id = createId("u_");
  const now = new Date().toISOString();

  const createAccount = db.transaction(() => {
    const existing = db
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(input.email) as { id: string } | undefined;
    if (existing) {
      throw new AuthError("An account with this email already exists. Try signing in instead.", 409, "email_taken");
    }

    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, input.email, input.name, passwordHash, now, now);

    claimLegacyLibraryIfFirstUser(id);
  });

  try {
    createAccount();
  } catch (error) {
    if (error instanceof AuthError) throw error;
    if (isUniqueConstraint(error)) {
      throw new AuthError("An account with this email already exists. Try signing in instead.", 409, "email_taken");
    }
    throw error;
  }

  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow;
  const token = createSession(id);
  return { user: mapUser(row), token };
}

export async function loginWithPassword(
  email: string,
  password: string,
): Promise<{ user: PublicUser; token: string }> {
  const row = db.prepare("SELECT * FROM users WHERE email = ?").get(email) as UserRow | undefined;
  const invalid = new AuthError("Incorrect email or password.", 401, "invalid_credentials");
  if (!row || !row.password_hash) {
    // Spend roughly the same time as a real hash check so unknown emails are harder to probe.
    await hashPassword(password);
    throw invalid;
  }

  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) throw invalid;

  const token = createSession(row.id);
  return { user: mapUser(row), token };
}

export async function loginWithGoogle(profile: {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
}): Promise<{ user: PublicUser; token: string }> {
  const now = new Date().toISOString();
  let userId = "";

  const ensureDriveNotUsedByAnotherAccount = (targetUserId: string) => {
    const driveOwner = db
      .prepare("SELECT user_id FROM drive_connections WHERE google_sub = ? AND user_id <> ?")
      .get(profile.sub, targetUserId) as { user_id: string } | undefined;
    if (driveOwner) {
      throw new AuthError(
        "This Google account is already used for Google Drive storage in another Clipnest account.",
        409,
        "google_drive_conflict",
      );
    }
  };

  const linkAccount = db.transaction(() => {
    const byGoogle = db.prepare("SELECT * FROM users WHERE google_sub = ?").get(profile.sub) as
      | UserRow
      | undefined;
    if (byGoogle) {
      userId = byGoogle.id;
      ensureDriveNotUsedByAnotherAccount(byGoogle.id);
      db.prepare(
        "UPDATE users SET name = ?, avatar_url = ?, updated_at = ? WHERE id = ?",
      ).run(profile.name, profile.picture ?? byGoogle.avatar_url, now, byGoogle.id);
      return;
    }

    const byEmail = db.prepare("SELECT * FROM users WHERE email = ?").get(profile.email) as
      | UserRow
      | undefined;
    if (byEmail) {
      if (byEmail.google_sub && byEmail.google_sub !== profile.sub) {
        throw new AuthError(
          "This email is already linked to a different Google account.",
          409,
          "google_account_conflict",
        );
      }
      userId = byEmail.id;
      ensureDriveNotUsedByAnotherAccount(byEmail.id);
      db.prepare(
        "UPDATE users SET google_sub = ?, avatar_url = ?, name = ?, updated_at = ? WHERE id = ?",
      ).run(profile.sub, profile.picture ?? byEmail.avatar_url, profile.name, now, byEmail.id);
      return;
    }

    userId = createId("u_");
    ensureDriveNotUsedByAnotherAccount(userId);
    try {
      db.prepare(
        `INSERT INTO users (id, email, name, google_sub, avatar_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(userId, profile.email, profile.name, profile.sub, profile.picture, now, now);
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new AuthError("An account with this email already exists. Try signing in instead.", 409, "email_taken");
      }
      throw error;
    }
    claimLegacyLibraryIfFirstUser(userId);
  });

  linkAccount();

  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as UserRow;
  const token = createSession(userId);
  return { user: mapUser(row), token };
}

export async function getCurrentUser(): Promise<PublicUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const now = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.avatar_url
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hashToken(token), now) as
    | { id: string; email: string; name: string; avatar_url: string | null }
    | undefined;
  if (!row) return null;

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    avatarUrl: row.avatar_url,
  };
}

export function destroySession(token: string | undefined): void {
  if (!token) return;
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

export async function requireUser(nextPath = "/"): Promise<PublicUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(safeNextPath(nextPath))}`);
  return user;
}

export function isSecureRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0]?.trim() === "https";
  return request.nextUrl.protocol === "https:";
}

export function setSessionCookie(
  response: NextResponse,
  token: string,
  request: NextRequest,
): void {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(request),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse, request: NextRequest): void {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(request),
    path: "/",
    maxAge: 0,
  });
}
