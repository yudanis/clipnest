import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/api-utils";
import {
  AuthError,
  normalizeEmail,
  normalizeName,
  passwordProblem,
  registerUser,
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
  const name = normalizeName(input.name);
  if (!name) return jsonError("Enter your name.", 400);

  const email = normalizeEmail(input.email);
  if (!email) return jsonError("Enter a valid email address.", 400);

  const problem = passwordProblem(input.password);
  if (problem) return jsonError(problem, 400);

  try {
    const { user, token } = await registerUser({
      name,
      email,
      password: input.password as string,
    });
    const response = NextResponse.json({ user }, { status: 201 });
    setSessionCookie(response, token, request);
    return response;
  } catch (error) {
    if (error instanceof AuthError) return jsonError(error.message, error.status);
    console.error("Registration failed:", error);
    return jsonError("Your account could not be created. Please try again.", 500);
  }
}
