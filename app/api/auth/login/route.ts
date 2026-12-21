import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/api-utils";
import {
  AuthError,
  loginWithPassword,
  normalizeEmail,
  setSessionCookie,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Invalid request body.", 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonError("Invalid request body.", 400);
  }

  const input = payload as Record<string, unknown>;
  const email = normalizeEmail(input.email);
  if (!email) return jsonError("Enter a valid email address.", 400);
  if (typeof input.password !== "string" || input.password.length === 0) {
    return jsonError("Enter your password.", 400);
  }
  if (input.password.length > 200) {
    return jsonError("Incorrect email or password.", 401);
  }

  try {
    const { user, token } = await loginWithPassword(email, input.password);
    const response = NextResponse.json({ user });
    setSessionCookie(response, token, request);
    return response;
  } catch (error) {
    if (error instanceof AuthError) return jsonError(error.message, error.status);
    console.error("Sign in failed:", error);
    return jsonError("You could not be signed in. Please try again.", 500);
  }
}
