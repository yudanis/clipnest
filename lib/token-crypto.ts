import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const KEY_BYTES = 32;
const IV_BYTES = 12;
const VERSION = "v1";
const AAD = Buffer.from("clipnest-drive-token-v1", "utf8");

/**
 * Reads CLIPNEST_TOKEN_KEY, which must be a base64 (or base64url) encoded 32-byte key.
 * Returns null when the key is missing or malformed so callers can explain the setup step.
 */
export function getTokenKey(): Buffer | null {
  const raw = process.env.CLIPNEST_TOKEN_KEY?.trim();
  if (!raw) return null;
  try {
    const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
    const key = Buffer.from(normalized, "base64");
    return key.length === KEY_BYTES ? key : null;
  } catch {
    return null;
  }
}

export function isTokenKeyConfigured(): boolean {
  return getTokenKey() !== null;
}

export function encryptToken(plaintext: string): string {
  const key = getTokenKey();
  if (!key) throw new Error("CLIPNEST_TOKEN_KEY is not configured.");

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptToken(payload: string): string {
  const key = getTokenKey();
  if (!key) throw new Error("CLIPNEST_TOKEN_KEY is not configured.");

  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) throw new Error("Unsupported token format.");

  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  const ciphertext = Buffer.from(parts[3], "base64url");
  if (iv.length !== IV_BYTES || tag.length !== 16) throw new Error("Corrupt encrypted token.");

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(AAD);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
