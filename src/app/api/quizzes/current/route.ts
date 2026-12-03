import { json } from "@/lib/http";
import { getCurrentQuiz } from "@/lib/quizzes";
import { nextSlot } from "@/lib/schedule";

export const dynamic = "force-dynamic";

/** Current quiz + server-authoritative schedule for the countdown. */
export async function GET() {
  const quiz = await getCurrentQuiz();
  return json({
    quiz: quiz && { id: quiz.id, title: quiz.title, topic: quiz.topic, publishedAt: quiz.published_at, questionCount: quiz.question_count },
    nextReleaseAt: nextSlot().toISOString(),
    serverNow: new Date().toISOString(),
  });
}
