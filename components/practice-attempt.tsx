"use client";

import { useCallback, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  ExternalLink,
  HardDrive,
  LoaderCircle,
  Mic,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { formatDate, formatDateTime, formatDuration } from "@/lib/format";
import {
  DIFFICULTY_LABELS,
  PRACTICE_NOTES_MAX_LENGTH,
  PRACTICE_RUBRIC,
  SELF_RATING_LABELS,
} from "@/lib/practice-content";
import type { InterviewAnswer, InterviewQuestion, PracticeAttempt as PracticeAttemptData } from "@/lib/types";
import { ConfirmDialog } from "./confirm-dialog";

type PracticeAttemptProps = {
  attempt: PracticeAttemptData;
  nextQuestion: InterviewQuestion | null;
};

const RATINGS = [1, 2, 3, 4, 5];

export function PracticeAttempt({ attempt, nextQuestion }: PracticeAttemptProps) {
  const router = useRouter();
  const { question, video } = attempt;

  const [answer, setAnswer] = useState<InterviewAnswer>(attempt.answer);
  const [rating, setRating] = useState<number | null>(attempt.answer.selfRating);
  const [notes, setNotes] = useState(attempt.answer.selfNotes);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const dirty = rating !== answer.selfRating || notes.trim() !== answer.selfNotes;

  const handleSaveReview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const response = await fetch(`/api/practice/answers/${answer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selfRating: rating, selfNotes: notes }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        answer?: InterviewAnswer;
        error?: string;
      };
      if (!response.ok || !payload.answer) {
        throw new Error(payload.error || "Your self-review could not be saved.");
      }
      setAnswer(payload.answer);
      setRating(payload.answer.selfRating);
      setNotes(payload.answer.selfNotes);
      setSaved(true);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Your self-review could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const closeDeleteDialog = useCallback(() => {
    if (deleting) return;
    setDeleteOpen(false);
    setDeleteError(null);
  }, [deleting]);

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(`/api/practice/answers/${answer.id}`, { method: "DELETE" });
      if (!response.ok && response.status !== 404) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || "The practice attempt could not be deleted.");
      }
      router.push("/practice");
      router.refresh();
    } catch (error) {
      setDeleting(false);
      setDeleteError(
        error instanceof Error ? error.message : "The practice attempt could not be deleted.",
      );
    }
  };

  return (
    <>
      <main className="container practice-page practice-attempt-page">
        <nav className="detail-breadcrumb" aria-label="Breadcrumb">
          <Link href="/practice" className="back-link">
            <ArrowLeft size={16} aria-hidden="true" />
            Practice
          </Link>
          <span className="crumb-separator" aria-hidden="true">
            /
          </span>
          <Link href={`/practice/${question.slug}`} className="back-link">
            {question.title}
          </Link>
          <span className="crumb-separator" aria-hidden="true">
            /
          </span>
          <span className="crumb-current" aria-current="page">
            Attempt
          </span>
        </nav>

        <div className="practice-attempt-grid">
          <div className="practice-attempt-main">
            <div className="player-shell practice-player-shell">
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video
                className="player-video"
                controls
                playsInline
                preload="metadata"
                poster={video.hasThumbnail ? `/api/videos/${video.id}/thumbnail` : undefined}
                src={`/api/videos/${video.id}/stream`}
                aria-label={`Practice answer to ${question.title}`}
              />
            </div>

            <section className="info-card card" aria-labelledby="attempt-heading">
              <div className="info-head">
                <div className="info-heading">
                  <p className="info-eyebrow">
                    Practice attempt · {formatDateTime(answer.createdAt)}
                  </p>
                  <h1 id="attempt-heading" className="detail-title">
                    {question.title}
                  </h1>
                </div>
                <span className={`practice-difficulty is-${question.difficulty}`}>
                  {DIFFICULTY_LABELS[question.difficulty]}
                </span>
              </div>

              <p className="practice-attempt-prompt">{question.prompt}</p>

              <div className="practice-attempt-facts">
                <span>
                  <Clock size={15} aria-hidden="true" />
                  {formatDuration(video.durationMs)}
                </span>
                <span>
                  <CalendarDays size={15} aria-hidden="true" />
                  {formatDate(answer.createdAt)}
                </span>
                <span>
                  {video.storageProvider === "drive" ? (
                    <Cloud size={15} aria-hidden="true" />
                  ) : (
                    <HardDrive size={15} aria-hidden="true" />
                  )}
                  {video.storageProvider === "drive" ? "Google Drive" : "This server"}
                </span>
                <span>
                  <Star size={15} aria-hidden="true" />
                  {answer.selfRating !== null
                    ? `${answer.selfRating}/5 · ${SELF_RATING_LABELS[answer.selfRating]}`
                    : "Not self-reviewed yet"}
                </span>
              </div>

              <div className="practice-attempt-actions">
                <Link href={`/practice/${question.slug}`} className="btn btn-primary">
                  <Mic size={17} aria-hidden="true" />
                  Try again
                </Link>
                {nextQuestion ? (
                  <Link href={`/practice/${nextQuestion.slug}`} className="btn btn-secondary">
                    Next question
                    <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                ) : (
                  <Link href="/practice" className="btn btn-secondary">
                    Back to question bank
                  </Link>
                )}
                <Link href={`/videos/${video.id}`} className="btn btn-ghost">
                  <ExternalLink size={16} aria-hidden="true" />
                  Open in library
                </Link>
              </div>
            </section>

            <section className="practice-self-review card" aria-labelledby="self-review-heading">
              <div className="practice-self-review-head">
                <div>
                  <p className="eyebrow">
                    <span className="eyebrow-dot" aria-hidden="true" />
                    Self-review
                  </p>
                  <h2 id="self-review-heading" className="practice-recorder-title">
                    How did that answer land?
                  </h2>
                </div>
                <span className="practice-guide-pill">
                  <Sparkles size={15} aria-hidden="true" />
                  Private to you
                </span>
              </div>
              <p className="practice-self-review-sub">
                Rewatch your answer, compare it with the rubric on the right, and leave a note for
                your next attempt. Your rating and notes are saved with this attempt only.
              </p>

              <form className="practice-self-review-form" onSubmit={handleSaveReview}>
                <fieldset className="practice-rating-fieldset">
                  <legend>Overall self-rating</legend>
                  <div
                    className="practice-rating-row"
                    role="group"
                    aria-label="Overall self-rating from 1 to 5"
                  >
                    {RATINGS.map((value) => {
                      const filled = rating !== null && value <= rating;
                      return (
                        <button
                          key={value}
                          type="button"
                          className={`practice-rating-btn${filled ? " is-filled" : ""}${
                            rating === value ? " is-selected" : ""
                          }`}
                          aria-pressed={rating === value}
                          aria-label={`${value} out of 5 — ${SELF_RATING_LABELS[value]}`}
                          onClick={() => {
                            setRating(value);
                            setSaved(false);
                          }}
                        >
                          <Star
                            size={20}
                            fill={filled ? "currentColor" : "none"}
                            aria-hidden="true"
                          />
                          <span>{value}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="practice-rating-caption">
                    <span>
                      {rating !== null
                        ? SELF_RATING_LABELS[rating]
                        : "Pick a score from 1 (needs work) to 5 (compelling)."}
                    </span>
                    {rating !== null ? (
                      <button
                        type="button"
                        className="practice-clear-rating"
                        onClick={() => {
                          setRating(null);
                          setSaved(false);
                        }}
                      >
                        Clear rating
                      </button>
                    ) : null}
                  </div>
                </fieldset>

                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="self-notes">Notes for your next attempt</label>
                    <span className="char-count">
                      {notes.length}/{PRACTICE_NOTES_MAX_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="self-notes"
                    className="textarea"
                    rows={5}
                    value={notes}
                    maxLength={PRACTICE_NOTES_MAX_LENGTH}
                    onChange={(event) => {
                      setNotes(event.target.value);
                      setSaved(false);
                    }}
                    placeholder="What worked? What would you tighten — the setup, your ownership, the result?"
                  />
                </div>

                {saveError ? (
                  <p className="form-error" role="alert">
                    {saveError}
                  </p>
                ) : null}

                <div className="practice-self-review-footer">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={saving || !dirty}
                  >
                    {saving ? (
                      <LoaderCircle size={17} className="spin" aria-hidden="true" />
                    ) : (
                      <Check size={17} aria-hidden="true" />
                    )}
                    {saving ? "Saving…" : "Save self-review"}
                  </button>
                  {saved && !dirty ? (
                    <span className="practice-saved-note" role="status">
                      <CheckCircle2 size={16} aria-hidden="true" />
                      Self-review saved
                    </span>
                  ) : null}
                </div>
              </form>
            </section>
          </div>

          <aside className="practice-side" aria-label="Review rubric and attempt actions">
            <section className="side-card card">
              <h2 className="side-title">Review rubric</h2>
              <ol className="practice-rubric-list">
                {PRACTICE_RUBRIC.map((dimension, index) => (
                  <li key={dimension.key}>
                    <span className="practice-rubric-number" aria-hidden="true">
                      {index + 1}
                    </span>
                    <div>
                      <strong>{dimension.label}</strong>
                      <p>{dimension.hint}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <section className="side-card card">
              <h2 className="side-title">What a strong answer covers</h2>
              <ul className="practice-check-list">
                {question.lookFor.map((item) => (
                  <li key={item}>
                    <CheckCircle2 size={17} aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="side-card card">
              <h2 className="side-title">Watch out for</h2>
              <ul className="practice-avoid-list">
                {question.avoid.map((item) => (
                  <li key={item}>
                    <AlertTriangle size={17} aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="side-card card">
              <h2 className="side-title">Manage attempt</h2>
              <div className="side-actions">
                <Link href={`/videos/${video.id}`} className="btn btn-secondary btn-block">
                  <ExternalLink size={16} aria-hidden="true" />
                  Open recording in library
                </Link>
                <button
                  type="button"
                  className="btn btn-ghost-danger btn-block"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  Delete attempt
                </button>
              </div>
              <p className="side-hint">
                Deleting removes the recording from Google Drive, its comments and this
                self-review.
              </p>
            </section>
          </aside>
        </div>
      </main>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete this practice attempt?"
        description={`“${question.title}”, its recording in Google Drive and your self-review will be permanently removed. This can't be undone.`}
        confirmLabel="Delete attempt"
        busy={deleting}
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onCancel={closeDeleteDialog}
      />
    </>
  );
}
