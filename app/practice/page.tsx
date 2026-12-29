import type { Metadata } from "next";
import { PracticeHub } from "@/components/practice-hub";
import { requireUser } from "@/lib/auth";
import { getDriveStatus } from "@/lib/drive-connections";
import { resumeDriveMigrationIfNeeded } from "@/lib/drive-migration";
import { driveNoticeFor } from "@/lib/drive-notices";
import {
  getPracticeStats,
  listPracticeAttempts,
  listQuestionSummaries,
} from "@/lib/practice";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Interview practice",
  description:
    "Practice behavioral interview questions with timed video answers, a clear rubric and private attempt history.",
};

type PracticePageProps = {
  searchParams: Promise<{ drive?: string | string[] }>;
};

export default async function PracticePage({ searchParams }: PracticePageProps) {
  const user = await requireUser("/practice");
  const params = await searchParams;
  const noticeCode = typeof params.drive === "string" ? params.drive : null;

  resumeDriveMigrationIfNeeded(user.id);
  const questions = listQuestionSummaries(user.id);
  const recentAttempts = listPracticeAttempts(user.id, { limit: 4 });
  const stats = getPracticeStats(user.id);
  const driveStatus = getDriveStatus(user.id);

  return (
    <PracticeHub
      questions={questions}
      recentAttempts={recentAttempts}
      stats={stats}
      driveStatus={driveStatus}
      driveNotice={driveNoticeFor(noticeCode)}
    />
  );
}
