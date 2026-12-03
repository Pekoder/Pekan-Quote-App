import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { QuizPlayer } from "@/components/QuizPlayer";
import { officialAttemptFor } from "@/lib/attempts";
import { getCurrentUser, getGuestId } from "@/lib/auth";
import { loadQuiz, toPublicQuiz } from "@/lib/quizzes";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ src?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const quiz = await loadQuiz((await params).id);
  return { title: quiz?.status === "published" ? quiz.title : "Quiz" };
}

export default async function QuizPage({ params, searchParams }: Props) {
  const [{ id }, { src }] = await Promise.all([params, searchParams]);
  const quiz = await loadQuiz(id);
  if (!quiz || quiz.status !== "published") notFound();
  const user = await getCurrentUser();
  const player = { userId: user?.id ?? null, guestId: user ? null : await getGuestId() };
  const official = await officialAttemptFor(player, quiz.id);

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:py-10">
      <QuizPlayer
        quiz={toPublicQuiz(quiz)}
        source={src?.slice(0, 32) ?? "direct"}
        practice={!!official}
        signedIn={!!user}
      />
    </div>
  );
}
