import { db } from "./db";
import { PRACTICE_NOTES_MAX_LENGTH } from "./practice-content";
import type {
  InterviewAnswer,
  InterviewAnswerStatus,
  InterviewQuestion,
  PracticeAttempt,
  PracticeQuestionSummary,
  PracticeStats,
} from "./types";
import { createId, getVideo } from "./videos";

type QuestionRow = {
  id: string;
  slug: string;
  title: string;
  category: string;
  difficulty: string;
  prompt: string;
  why_it_matters: string;
  time_guide_seconds: number;
  look_for_json: string;
  avoid_json: string;
  sort_order: number;
  created_at: string;
};

type AnswerRow = {
  id: string;
  question_id: string;
  video_id: string;
  status: string;
  self_rating: number | null;
  self_notes: string;
  overall_score: number | null;
  created_at: string;
  updated_at: string;
};

type QuestionSummaryRow = QuestionRow & {
  attempt_count: number;
  latest_attempt_id: string | null;
  latest_attempt_at: string | null;
  latest_self_rating: number | null;
};

const questionSelect = `
  SELECT id, slug, title, category, difficulty, prompt, why_it_matters, time_guide_seconds,
         look_for_json, avoid_json, sort_order, created_at
  FROM interview_questions
`;

const answerSelect = `
  SELECT id, question_id, video_id, status, self_rating, self_notes, overall_score,
         created_at, updated_at
  FROM interview_answers
`;

function parseStringList(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === "string");
  } catch {
    return [];
  }
}

function isAnswerStatus(value: string): value is InterviewAnswerStatus {
  return (
    value === "recorded" ||
    value === "pending" ||
    value === "transcribing" ||
    value === "evaluating" ||
    value === "completed" ||
    value === "failed"
  );
}

function mapQuestion(row: QuestionRow): InterviewQuestion {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category as InterviewQuestion["category"],
    difficulty: row.difficulty as InterviewQuestion["difficulty"],
    prompt: row.prompt,
    whyItMatters: row.why_it_matters,
    timeGuideSeconds: row.time_guide_seconds,
    lookFor: parseStringList(row.look_for_json),
    avoid: parseStringList(row.avoid_json),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

function mapAnswer(row: AnswerRow): InterviewAnswer {
  return {
    id: row.id,
    questionId: row.question_id,
    videoId: row.video_id,
    status: isAnswerStatus(row.status) ? row.status : "recorded",
    selfRating: row.self_rating,
    selfNotes: row.self_notes,
    overallScore: row.overall_score,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listQuestions(): InterviewQuestion[] {
  const rows = db
    .prepare(`${questionSelect} ORDER BY sort_order ASC, rowid ASC`)
    .all() as QuestionRow[];
  return rows.map(mapQuestion);
}

export function getQuestionBySlug(slug: string): InterviewQuestion | null {
  const row = db
    .prepare(`${questionSelect} WHERE slug = ?`)
    .get(slug) as QuestionRow | undefined;
  return row ? mapQuestion(row) : null;
}

export function getQuestionById(id: string): InterviewQuestion | null {
  const row = db.prepare(`${questionSelect} WHERE id = ?`).get(id) as QuestionRow | undefined;
  return row ? mapQuestion(row) : null;
}

export function getNextQuestion(currentSlug: string): InterviewQuestion | null {
  const questions = listQuestions();
  if (questions.length < 2) return null;
  const index = questions.findIndex((question) => question.slug === currentSlug);
  if (index === -1) return questions[0];
  return questions[(index + 1) % questions.length];
}

/** Question bank with per-user attempt counts, newest attempt and latest self-rating. */
export function listQuestionSummaries(userId: string): PracticeQuestionSummary[] {
  const rows = db
    .prepare(
      `SELECT q.id, q.slug, q.title, q.category, q.difficulty, q.prompt, q.why_it_matters,
              q.time_guide_seconds, q.look_for_json, q.avoid_json, q.sort_order, q.created_at,
              (
                SELECT COUNT(*) FROM interview_answers a
                WHERE a.question_id = q.id AND a.user_id = ?
              ) AS attempt_count,
              (
                SELECT a.id FROM interview_answers a
                WHERE a.question_id = q.id AND a.user_id = ?
                ORDER BY a.created_at DESC, a.rowid DESC LIMIT 1
              ) AS latest_attempt_id,
              (
                SELECT a.created_at FROM interview_answers a
                WHERE a.question_id = q.id AND a.user_id = ?
                ORDER BY a.created_at DESC, a.rowid DESC LIMIT 1
              ) AS latest_attempt_at,
              (
                SELECT a.self_rating FROM interview_answers a
                WHERE a.question_id = q.id AND a.user_id = ?
                ORDER BY a.created_at DESC, a.rowid DESC LIMIT 1
              ) AS latest_self_rating
       FROM interview_questions q
       ORDER BY q.sort_order ASC, q.rowid ASC`,
    )
    .all(userId, userId, userId, userId) as QuestionSummaryRow[];

  return rows.map((row) => ({
    question: mapQuestion(row),
    attemptCount: row.attempt_count,
    latestAttemptId: row.latest_attempt_id,
    latestAttemptAt: row.latest_attempt_at,
    latestSelfRating: row.latest_self_rating,
  }));
}

function listAnswerRows(
  userId: string,
  options: { questionId?: string; limit?: number } = {},
): AnswerRow[] {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  if (options.questionId) {
    return db
      .prepare(
        `${answerSelect}
         WHERE user_id = ? AND question_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?`,
      )
      .all(userId, options.questionId, limit) as AnswerRow[];
  }
  return db
    .prepare(
      `${answerSelect}
       WHERE user_id = ?
       ORDER BY created_at DESC, rowid DESC
       LIMIT ?`,
    )
    .all(userId, limit) as AnswerRow[];
}

/** The caller's own attempts, newest first, with their recording and question. */
export function listPracticeAttempts(
  userId: string,
  options: { questionId?: string; limit?: number } = {},
): PracticeAttempt[] {
  const rows = listAnswerRows(userId, options);
  const questionCache = new Map<string, InterviewQuestion | null>();
  const attempts: PracticeAttempt[] = [];

  for (const row of rows) {
    if (!questionCache.has(row.question_id)) {
      questionCache.set(row.question_id, getQuestionById(row.question_id));
    }
    const question = questionCache.get(row.question_id);
    const video = getVideo(row.video_id, userId);
    if (!question || !video) continue;
    attempts.push({ answer: mapAnswer(row), question, video });
  }
  return attempts;
}

/** Returns a practice attempt only when it belongs to the given user. */
export function getPracticeAttempt(id: string, userId: string): PracticeAttempt | null {
  const row = db
    .prepare(`${answerSelect} WHERE id = ? AND user_id = ?`)
    .get(id, userId) as AnswerRow | undefined;
  if (!row) return null;

  const question = getQuestionById(row.question_id);
  const video = getVideo(row.video_id, userId);
  if (!question || !video) return null;
  return { answer: mapAnswer(row), question, video };
}

export function createPracticeAnswer(input: {
  userId: string;
  questionId: string;
  videoId: string;
  status?: InterviewAnswerStatus;
}): InterviewAnswer {
  const id = createId("a_");
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO interview_answers
      (id, user_id, question_id, video_id, status, self_rating, self_notes, attempt_count,
       created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, '', 1, ?, ?)`,
  ).run(id, input.userId, input.questionId, input.videoId, input.status ?? "recorded", now, now);

  const row = db.prepare(`${answerSelect} WHERE id = ?`).get(id) as AnswerRow | undefined;
  if (!row) throw new Error("Failed to load the practice attempt after creating it.");
  return mapAnswer(row);
}

export type PracticeReviewChanges = {
  selfRating?: number | null;
  selfNotes?: string;
};

/** Saves the user's own review of an attempt. Returns null when the attempt isn't theirs. */
export function updatePracticeAnswer(
  id: string,
  userId: string,
  changes: PracticeReviewChanges,
): InterviewAnswer | null {
  const existing = db
    .prepare(`${answerSelect} WHERE id = ? AND user_id = ?`)
    .get(id, userId) as AnswerRow | undefined;
  if (!existing) return null;

  const selfRating =
    changes.selfRating !== undefined ? changes.selfRating : existing.self_rating;
  const selfNotes =
    changes.selfNotes !== undefined
      ? changes.selfNotes.replace(/\r\n/g, "\n").trim().slice(0, PRACTICE_NOTES_MAX_LENGTH)
      : existing.self_notes;

  db.prepare(
    `UPDATE interview_answers
     SET self_rating = ?, self_notes = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  ).run(selfRating, selfNotes, new Date().toISOString(), id, userId);

  const row = db
    .prepare(`${answerSelect} WHERE id = ? AND user_id = ?`)
    .get(id, userId) as AnswerRow;
  return mapAnswer(row);
}

export function getPracticeStats(userId: string): PracticeStats {
  const questions = db
    .prepare("SELECT COUNT(*) AS count FROM interview_questions")
    .get() as { count: number };
  const answers = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COUNT(DISTINCT question_id) AS practiced,
              COUNT(self_rating) AS rated,
              AVG(self_rating) AS average
       FROM interview_answers
       WHERE user_id = ?`,
    )
    .get(userId) as {
    total: number;
    practiced: number;
    rated: number;
    average: number | null;
  };

  return {
    questionCount: questions.count,
    attemptedQuestions: answers.practiced,
    totalAttempts: answers.total,
    ratedAttempts: answers.rated,
    averageSelfRating:
      answers.average === null ? null : Math.round(answers.average * 10) / 10,
  };
}
