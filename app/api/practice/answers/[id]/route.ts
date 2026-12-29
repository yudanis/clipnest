import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { DriveApiError } from "@/lib/drive-errors";
import { driveErrorResponse } from "@/lib/drive-http";
import { PRACTICE_NOTES_MAX_LENGTH } from "@/lib/practice-content";
import {
  getPracticeAttempt,
  updatePracticeAnswer,
  type PracticeReviewChanges,
} from "@/lib/practice";
import { deleteVideoForUser } from "@/lib/video-actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;
  const attempt = getPracticeAttempt(id, user.id);
  if (!attempt) return jsonError("Practice attempt not found.", 404);
  return NextResponse.json({ attempt });
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;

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
  const changes: PracticeReviewChanges = {};

  if ("selfRating" in input) {
    const value = input.selfRating;
    if (value === null) {
      changes.selfRating = null;
    } else if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5) {
      changes.selfRating = value;
    } else {
      return jsonError("Choose a self-rating from 1 to 5, or clear it.", 400);
    }
  }

  if ("selfNotes" in input) {
    if (typeof input.selfNotes !== "string") {
      return jsonError("Notes must be text.", 400);
    }
    if (input.selfNotes.length > PRACTICE_NOTES_MAX_LENGTH) {
      return jsonError(
        `Keep your notes under ${PRACTICE_NOTES_MAX_LENGTH.toLocaleString("en-US")} characters.`,
        400,
      );
    }
    changes.selfNotes = input.selfNotes;
  }

  if (Object.keys(changes).length === 0) {
    return jsonError("Nothing to update.", 400);
  }

  const answer = updatePracticeAnswer(id, user.id, changes);
  if (!answer) return jsonError("Practice attempt not found.", 404);
  return NextResponse.json({ answer });
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const { id } = await params;
  const attempt = getPracticeAttempt(id, user.id);
  if (!attempt) return jsonError("Practice attempt not found.", 404);

  try {
    // Deleting the recording also cascades to the practice answer and its review.
    await deleteVideoForUser(attempt.video.id, user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof DriveApiError) return driveErrorResponse(error);
    console.error("Failed to delete practice attempt:", error);
    return jsonError("The practice attempt could not be deleted. Please try again.", 500);
  }
}
