import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Mic,
  Play,
  Star,
} from "lucide-react";
import { DrivePanel } from "@/components/drive-panel";
import { PracticeRecorder } from "@/components/practice-recorder";
import { requireUser } from "@/lib/auth";
import { getDriveStatus } from "@/lib/drive-connections";
import { resumeDriveMigrationIfNeeded } from "@/lib/drive-migration";
import { driveNoticeFor } from "@/lib/drive-notices";
import { formatDateTime, formatDuration, formatRelativeDate } from "@/lib/format";
import {
  DIFFICULTY_LABELS,
  PRACTICE_RUBRIC,
  SELF_RATING_LABELS,
} from "@/lib/practice-content";
import {
  getNextQuestion,
  getQuestionBySlug,
  listPracticeAttempts,
} from "@/lib/practice";

export const dynamic = "force-dynamic";

type PracticeQuestionPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ drive?: string | string[] }>;
};

export async function generateMetadata({
  params,
}: PracticeQuestionPageProps): Promise<Metadata> {
  const { slug } = await params;
  const question = getQuestionBySlug(slug);
  if (!question) return { title: "Practice question not found" };
  return {
    title: `${question.title} — Interview practice`,
    description: question.prompt,
  };
}

function categoryKey(category: string): string {
  return category.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

export default async function PracticeQuestionPage({
  params,
  searchParams,
}: PracticeQuestionPageProps) {
  const { slug } = await params;
  const user = await requireUser(`/practice/${slug}`);
  const question = getQuestionBySlug(slug);
  if (!question) notFound();

  const query = await searchParams;
  const noticeCode = typeof query.drive === "string" ? query.drive : null;

  resumeDriveMigrationIfNeeded(user.id);
  const driveStatus = getDriveStatus(user.id);
  const ready = driveStatus.connected && !driveStatus.needsReconnect;
  const attempts = listPracticeAttempts(user.id, { questionId: question.id, limit: 20 });
  const nextQuestion = getNextQuestion(question.slug);

  return (
    <main className="container practice-page practice-question-page">
      <nav className="detail-breadcrumb" aria-label="Breadcrumb">
        <Link href="/practice" className="back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          Practice
        </Link>
        <span className="crumb-separator" aria-hidden="true">
          /
        </span>
        <span className="crumb-current" aria-current="page">
          {question.title}
        </span>
      </nav>

      <header className="practice-question-head">
        <div className="practice-question-badges">
          <span className="practice-category" data-category={categoryKey(question.category)}>
            {question.category}
          </span>
          <span className={`practice-difficulty is-${question.difficulty}`}>
            {DIFFICULTY_LABELS[question.difficulty]}
          </span>
          <span className="practice-guide-pill">
            <Clock size={15} aria-hidden="true" />
            Aim for {formatDuration(question.timeGuideSeconds * 1000)}
          </span>
        </div>
        <h1 className="practice-question-heading">{question.title}</h1>
        <p className="practice-question-ask">{question.prompt}</p>
      </header>

      <div className="practice-question-layout">
        <div className="practice-question-main">
          <PracticeRecorder
            key={question.id}
            question={{
              id: question.id,
              slug: question.slug,
              title: question.title,
              prompt: question.prompt,
              timeGuideSeconds: question.timeGuideSeconds,
            }}
            driveReady={ready}
            driveEmail={driveStatus.googleEmail}
            nextPath={`/practice/${question.slug}`}
          />

          {!ready ? (
            <DrivePanel
              initialStatus={driveStatus}
              initialNotice={driveNoticeFor(noticeCode)}
              nextPath={`/practice/${question.slug}`}
              purpose="practice"
            />
          ) : null}

          <section className="practice-attempts-section" aria-labelledby="question-attempts-heading">
            <div className="practice-section-head">
              <div>
                <h2 id="question-attempts-heading" className="section-title">
                  Your attempts
                </h2>
                <p className="section-sub">
                  {attempts.length === 0
                    ? "Answers to this question will collect here."
                    : `${attempts.length} ${attempts.length === 1 ? "attempt" : "attempts"} on this question — newest first.`}
                </p>
              </div>
            </div>

            {attempts.length === 0 ? (
              <div className="practice-empty card">
                <span className="practice-empty-icon" aria-hidden="true">
                  <Mic size={22} />
                </span>
                <div>
                  <h3>No attempts yet</h3>
                  <p>
                    Turn on your camera above and record your first answer
                    {ready
                      ? ". It saves to your Google Drive and you can rewatch it and leave a self-review straight afterwards."
                      : ". It saves privately on this server, and you can rewatch it and leave a self-review straight afterwards."}
                  </p>
                </div>
              </div>
            ) : (
              <div className="practice-attempt-list">
                {attempts.map(({ answer, video }) => (
                  <Link
                    key={answer.id}
                    href={`/practice/answers/${answer.id}`}
                    className="practice-attempt-card card"
                  >
                    <span className="practice-attempt-thumb" aria-hidden="true">
                      {video.hasThumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/videos/${video.id}/thumbnail`} alt="" />
                      ) : (
                        <span className="practice-attempt-fallback">
                          <Play size={18} fill="currentColor" />
                        </span>
                      )}
                    </span>
                    <span className="practice-attempt-copy">
                      <strong>{formatRelativeDate(answer.createdAt)}</strong>
                      <span>
                        {formatDateTime(answer.createdAt)} · {formatDuration(video.durationMs)}
                      </span>
                    </span>
                    <span className="practice-attempt-rating">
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
            )}
          </section>
        </div>

        <aside className="practice-side" aria-label="Answer guidance">
          <section className="side-card card">
            <h2 className="side-title">Why interviewers ask this</h2>
            <p className="practice-side-text">{question.whyItMatters}</p>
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
            <h2 className="side-title">Answer framework</h2>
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

          {nextQuestion ? (
            <Link
              href={`/practice/${nextQuestion.slug}`}
              className="btn btn-secondary btn-block practice-next-link"
            >
              <span>Next: {nextQuestion.title}</span>
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          ) : null}
        </aside>
      </div>
    </main>
  );
}
