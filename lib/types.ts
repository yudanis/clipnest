export type VideoStorageProvider = "local" | "drive";

export type Video = {
  id: string;
  title: string;
  description: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  hasThumbnail: boolean;
  isCompressed: boolean;
  storageProvider: VideoStorageProvider;
  views: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
};

export type Comment = {
  id: string;
  videoId: string;
  author: string;
  body: string;
  timestampMs: number | null;
  createdAt: string;
};

export type PublicUser = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
};

export type DriveSetupIssue = "google_oauth" | "token_key";

export type DriveMigrationState = "idle" | "running" | "completed" | "error";

export type DriveStatus = {
  configured: boolean;
  missingSetup: DriveSetupIssue[];
  connected: boolean;
  needsReconnect: boolean;
  googleEmail: string | null;
  migration: {
    state: DriveMigrationState;
    error: string | null;
    total: number;
    driveVideos: number;
    localVideos: number;
    pendingThumbnails: number;
  };
};

export type InterviewCategory =
  | "Teamwork"
  | "Conflict"
  | "Failure"
  | "Leadership"
  | "Ambiguity"
  | "Impact";

export type InterviewDifficulty = "warmup" | "core" | "stretch";

export type InterviewQuestion = {
  id: string;
  slug: string;
  title: string;
  category: InterviewCategory;
  difficulty: InterviewDifficulty;
  prompt: string;
  whyItMatters: string;
  timeGuideSeconds: number;
  lookFor: string[];
  avoid: string[];
  sortOrder: number;
  createdAt: string;
};

export type InterviewAnswerStatus =
  | "recorded"
  | "pending"
  | "transcribing"
  | "evaluating"
  | "completed"
  | "failed";

export type InterviewAnswer = {
  id: string;
  questionId: string;
  videoId: string;
  status: InterviewAnswerStatus;
  selfRating: number | null;
  selfNotes: string;
  overallScore: number | null;
  createdAt: string;
  updatedAt: string;
};

/** One practice attempt with the question it answers and its library recording. */
export type PracticeAttempt = {
  answer: InterviewAnswer;
  question: InterviewQuestion;
  video: Video;
};

export type PracticeQuestionSummary = {
  question: InterviewQuestion;
  attemptCount: number;
  latestAttemptId: string | null;
  latestAttemptAt: string | null;
  latestSelfRating: number | null;
};

export type PracticeStats = {
  questionCount: number;
  attemptedQuestions: number;
  totalAttempts: number;
  ratedAttempts: number;
  averageSelfRating: number | null;
};
