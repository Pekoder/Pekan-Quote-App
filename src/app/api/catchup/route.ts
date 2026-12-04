import { getPlayer } from "@/lib/auth";
import { countMissedQuizzes, listWrongAnswers } from "@/lib/catchup";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Badge counts for the Catch-up tab: unplayed released quizzes and unresolved wrong answers. */
export async function GET() {
  const player = await getPlayer();
  if (!player.userId && !player.guestId) return json({ missed: 0, toReview: 0 });
  const [missed, wrong] = await Promise.all([countMissedQuizzes(player), listWrongAnswers(player, 100)]);
  return json({ missed, toReview: wrong.length });
}
