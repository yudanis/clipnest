import { NextResponse, type NextRequest } from "next/server";
import { decodeHeader, jsonError, normalizeDescription, normalizeTitle } from "@/lib/api-utils";
import { getCurrentUser } from "@/lib/auth";
import { PRACTICE_MAX_SECONDS } from "@/lib/practice-content";
import {
  createPracticeAnswer,
  getQuestionBySlug,
  listPracticeAttempts,
} from "@/lib/practice";
import { saveRecording } from "@/lib/recording-upload";
import { deleteVideoForUser } from "@/lib/video-actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const params = request.nextUrl.searchParams;
  const questionSlug = params.get("question")?.trim() ?? "";
  let questionId: string | undefined;
  if (questionSlug) {
    const question = getQuestionBySlug(questionSlug);
    if (!question) return jsonError("Practice question not found.", 404);
    questionId = question.id;
  }

  const rawLimit = Number(params.get("limit") ?? "50");
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.round(rawLimit))) : 50;
  return NextResponse.json({
    attempts: listPracticeAttempts(user.id, { questionId, limit }),
  });
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please sign in to continue.", 401);

  const questionSlug = decodeHeader(request.headers.get("x-question-slug")).trim();
  const question = questionSlug ? getQuestionBySlug(questionSlug) : null;
  if (!question) return jsonError("Practice question not found.", 404);

  const rawDuration = Number(request.headers.get("x-video-duration-ms") ?? "0");
  const durationMs = Number.isFinite(rawDuration)
    ? Math.max(0, Math.min(Math.round(rawDuration), PRACTICE_MAX_SECONDS * 1000))
    : 0;

  const title = normalizeTitle(`Practice: ${question.title}`);
  const description = normalizeDescription(`Behavioral practice — ${question.prompt}`);
  if (!title || description === null) {
    return jsonError("The practice question could not be prepared. Please try again.", 400);
  }

  // Practice works without Google Drive: answers fall back to local storage and move into the
  // user's Drive automatically once they connect it.
  const saved = await saveRecording({
    request,
    userId: user.id,
    title,
    description,
    durationMs,
    allowLocalFallback: true,
  });
  if (!saved.ok) return saved.response;

  try {
    const answer = createPracticeAnswer({
      userId: user.id,
      questionId: question.id,
      videoId: saved.video.id,
    });
    return NextResponse.json(
      { answer, question, video: saved.video },
      { status: 201 },
    );
  } catch (error) {
    console.error("Failed to create practice attempt:", error);
    await deleteVideoForUser(saved.video.id, user.id).catch((cleanupError) => {
      console.error(
        "Could not remove recording after practice attempt failed:",
        cleanupError instanceof Error ? cleanupError.message : cleanupError,
      );
    });
    return jsonError("The practice attempt could not be saved. Please try again.", 500);
  }
}
