"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Clock,
  Mic,
  Play,
  Sparkles,
  Star,
  Target,
  Video,
} from "lucide-react";
import type { DriveNotice } from "@/lib/drive-notices";
import { formatDuration, formatRelativeDate } from "@/lib/format";
import {
  DIFFICULTY_LABELS,
  SELF_RATING_LABELS,
} from "@/lib/practice-content";
import type {
  DriveStatus,
  InterviewCategory,
  PracticeAttempt,
  PracticeQuestionSummary,
  PracticeStats,
} from "@/lib/types";
import { DrivePanel } from "./drive-panel";

type CategoryFilter = "All" | InterviewCategory;

type PracticeHubProps = {
  questions: PracticeQuestionSummary[];
  recentAttempts: PracticeAttempt[];
  stats: PracticeStats;
  driveStatus: DriveStatus;
  driveNotice: DriveNotice | null;
};

function categoryKey(category: string): string {
  return category.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

export function PracticeHub({
  questions,
  recentAttempts,
  stats,
  driveStatus,
  driveNotice,
}: PracticeHubProps) {
  const [category, setCategory] = useState<CategoryFilter>("All");
  const driveReady = driveStatus.connected && !driveStatus.needsReconnect;

  const categories = useMemo(() => {
    const seen: InterviewCategory[] = [];
    for (const entry of questions) {
      if (!seen.includes(entry.question.category)) seen.push(entry.question.category);
    }
    return seen;
  }, [questions]);

  const visible = useMemo(
    () =>
      category === "All"
        ? questions
        : questions.filter((entry) => entry.question.category === category),
    [questions, category],
  );

  const startQuestion = useMemo(() => {
    const unpractisedWarmup = questions.find(
      (entry) => entry.attemptCount === 0 && entry.question.difficulty === "warmup",
    );
    if (unpractisedWarmup) return unpractisedWarmup.question;
    const unpractised = questions.find((entry) => entry.attemptCount === 0);
    return (unpractised ?? questions[0])?.question ?? null;
  }, [questions]);

  return (
    <>
      <main className="container practice-page">
        <section className="library-hero practice-hero" aria-labelledby="practice-heading">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              Interview practice
            </p>
            <h1 id="practice-heading" className="hero-title">
              Practice the stories <em>that get you hired.</em>
            </h1>
            <p className="hero-sub">
              Pick a behavioral question, record a timed answer, and review it against a clear
              rubric. Answers save privately to your Google Drive when connected — or to this
              server until you connect one. Retry until the story feels effortless.
            </p>
            <div className="hero-actions">
              {startQuestion ? (
                <Link href={`/practice/${startQuestion.slug}`} className="btn btn-primary btn-lg">
                  <Mic size={19} aria-hidden="true" />
                  {stats.totalAttempts === 0 ? "Start a warm-up" : "Practice a question"}
                </Link>
              ) : null}
              <a href="#question-bank" className="btn btn-secondary btn-lg">
                <Target size={18} aria-hidden="true" />
                Browse questions
              </a>
            </div>
          </div>

          <aside className="hero-panel" aria-label="Practice at a glance">
            <div className="hero-panel-glow" aria-hidden="true" />
            <div className="hero-panel-head">
              <span className="hero-panel-label">Your practice</span>
              <span className="hero-panel-status">
                <span className="status-pulse" aria-hidden="true" />
                {driveReady ? "Stored in Google Drive" : "Stored on this server"}
              </span>
            </div>
            <div className="hero-stats">
              <div className="stat-card">
                <span className="stat-label">Questions</span>
                <strong className="stat-value">{stats.questionCount}</strong>
              </div>
              <div className="stat-card">
                <span className="stat-label">Attempts</span>
                <strong className="stat-value">{stats.totalAttempts}</strong>
              </div>
              <div className="stat-card">
                <span className="stat-label">Practiced</span>
                <strong className="stat-value">
                  {stats.attemptedQuestions}/{stats.questionCount}
                </strong>
              </div>
            </div>
            <p className="hero-panel-note">
              <Sparkles size={15} aria-hidden="true" />
              {stats.averageSelfRating !== null
                ? `Your average self-rating is ${stats.averageSelfRating.toFixed(1)} / 5 across ${stats.ratedAttempts} reviewed ${stats.ratedAttempts === 1 ? "attempt" : "attempts"}.`
                : driveReady
                  ? "Answers are saved privately to your Google Drive. Rewatch each one and leave yourself a self-review."
                  : "Answers are saved privately on this server. Connect Google Drive whenever you like and they move there automatically."}
            </p>
          </aside>
        </section>

        <DrivePanel
          initialStatus={driveStatus}
          initialNotice={driveNotice}
          nextPath="/practice"
          purpose="practice"
        />

        {recentAttempts.length > 0 ? (
          <section className="practice-section" aria-labelledby="recent-attempts-heading">
            <div className="library-toolbar">
              <div className="library-heading-group">
                <h2 id="recent-attempts-heading" className="section-title">
                  Recent attempts
                </h2>
                <p className="section-sub">Pick up where you left off, or watch one back.</p>
              </div>
            </div>
            <div className="practice-recent-list">
              {recentAttempts.map(({ answer, question, video }) => (
                <Link
                  key={answer.id}
                  href={`/practice/answers/${answer.id}`}
                  className="practice-recent-card card"
                >
                  <span className="practice-recent-play" aria-hidden="true">
                    <Play size={18} fill="currentColor" />
                  </span>
                  <span className="practice-recent-copy">
                    <strong>{question.title}</strong>
                    <span>
                      {formatRelativeDate(answer.createdAt)} · {formatDuration(video.durationMs)} ·{" "}
                      {question.category}
                    </span>
                  </span>
                  <span className="practice-recent-rating">
                    {answer.selfRating !== null ? (
                      <>
                        <Star size={15} fill="currentColor" aria-hidden="true" />
                        {answer.selfRating}/5 · {SELF_RATING_LABELS[answer.selfRating]}
                      </>
                    ) : (
                      "Not self-reviewed yet"
                    )}
                  </span>
                  <ArrowRight size={17} aria-hidden="true" className="practice-recent-arrow" />
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        <section
          className="library-section practice-section"
          id="question-bank"
          aria-labelledby="question-bank-heading"
        >
          <div className="library-toolbar">
            <div className="library-heading-group">
              <h2 id="question-bank-heading" className="section-title">
                Question bank
              </h2>
              <p className="section-sub" aria-live="polite">
                {category === "All"
                  ? `${questions.length} behavioral questions across ${categories.length} competencies`
                  : `${visible.length} ${visible.length === 1 ? "question" : "questions"} in ${category}`}
              </p>
            </div>

            <div className="practice-filter" role="group" aria-label="Filter by competency">
              {(["All", ...categories] as CategoryFilter[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`practice-filter-chip${category === option ? " is-active" : ""}`}
                  aria-pressed={category === option}
                  onClick={() => setCategory(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>

          <div className="practice-question-grid">
            {visible.map(({ question, attemptCount, latestAttemptAt, latestSelfRating }) => (
              <article key={question.id} className="practice-question-card card">
                <div className="practice-question-top">
                  <span
                    className="practice-category"
                    data-category={categoryKey(question.category)}
                  >
                    {question.category}
                  </span>
                  <span className={`practice-difficulty is-${question.difficulty}`}>
                    {DIFFICULTY_LABELS[question.difficulty]}
                  </span>
                </div>

                <h3 className="practice-question-title">
                  <Link href={`/practice/${question.slug}`}>{question.title}</Link>
                </h3>
                <p className="practice-question-prompt">{question.prompt}</p>

                <div className="practice-question-meta">
                  <span>
                    <Clock size={15} aria-hidden="true" />
                    Aim for {formatDuration(question.timeGuideSeconds * 1000)}
                  </span>
                  <span>
                    <Mic size={15} aria-hidden="true" />
                    {attemptCount === 0
                      ? "No attempts yet"
                      : `${attemptCount} ${attemptCount === 1 ? "attempt" : "attempts"}`}
                  </span>
                </div>

                <div className="practice-question-footer">
                  {latestAttemptAt ? (
                    <span className="practice-question-last">
                      Last tried {formatRelativeDate(latestAttemptAt)}
                      {latestSelfRating !== null ? ` · ${latestSelfRating}/5` : ""}
                    </span>
                  ) : (
                    <span className="practice-question-last is-new">
                      <Sparkles size={14} aria-hidden="true" />
                      Not tried yet
                    </span>
                  )}
                  <Link
                    href={`/practice/${question.slug}`}
                    className={`btn btn-sm ${attemptCount === 0 ? "btn-primary" : "btn-secondary"}`}
                  >
                    {attemptCount === 0 ? (
                      <>
                        <Video size={15} aria-hidden="true" />
                        Start answer
                      </>
                    ) : (
                      <>
                        <Mic size={15} aria-hidden="true" />
                        Practice again
                      </>
                    )}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container site-footer-inner">
          <span>Clipnest · practice answers stay private to your account and Google Drive.</span>
          <span className="footer-hint">Aim for one clear story per answer</span>
        </div>
      </footer>
    </>
  );
}
