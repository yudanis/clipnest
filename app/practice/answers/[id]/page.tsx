import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PracticeAttempt } from "@/components/practice-attempt";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { getNextQuestion, getPracticeAttempt } from "@/lib/practice";

export const dynamic = "force-dynamic";

type PracticeAnswerPageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: PracticeAnswerPageProps): Promise<Metadata> {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return { title: "Practice attempt not found" };
  const attempt = getPracticeAttempt(id, user.id);
  if (!attempt) return { title: "Practice attempt not found" };
  return {
    title: `${attempt.question.title} — Practice attempt`,
    description: `A recorded practice answer to “${attempt.question.prompt}”`,
  };
}

export default async function PracticeAnswerPage({ params }: PracticeAnswerPageProps) {
  const { id } = await params;
  const user = await requireUser(`/practice/answers/${id}`);
  const attempt = getPracticeAttempt(id, user.id);
  if (!attempt) notFound();

  const nextQuestion = getNextQuestion(attempt.question.slug);
  return <PracticeAttempt key={attempt.answer.id} attempt={attempt} nextQuestion={nextQuestion} />;
}
