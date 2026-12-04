import { ownerClause } from "./attempts";
import type { Player } from "./auth";
import { SLOT_MS } from "./config";
import { query, queryOne } from "./db";

/**
 * Catch-up: every quiz released since a player started that they haven't answered yet, and
 * the questions they got wrong and haven't since answered correctly. Nothing expires; quizzes
 * stay playable forever, and the first completed attempt still counts as official.
 */

export interface MissedQuiz {
  id: string;
  title: string;
  topic: string;
  publishedAt: Date;
  questionCount: number;
}

export interface WrongAnswer {
  questionId: string;
  prompt: string;
  quizId: string;
  quizTitle: string;
  topic: string;
  answeredAt: Date;
}

/** When the player "joined": account creation, first attempt or first push subscription. */
async function playerSince(player: Player): Promise<Date | null> {
  if (player.userId) {
    const row = await queryOne<{ since: Date }>(
      `SELECT least(u.created_at, (SELECT min(started_at) FROM quiz_attempts WHERE user_id = u.id)) AS since
         FROM users u WHERE u.id = $1`,
      [player.userId],
    );
    return row?.since ?? null;
  }
  if (player.guestId) {
    const row = await queryOne<{ since: Date | null }>(
      `SELECT least(
                (SELECT min(started_at) FROM quiz_attempts WHERE guest_id = $1 AND user_id IS NULL),
                (SELECT min(created_at) FROM push_subscriptions WHERE guest_id = $1 AND user_id IS NULL)
              ) AS since`,
      [player.guestId],
    );
    return row?.since ?? null;
  }
  return null;
}

/** Released quizzes (other than the live one) the player hasn't completed, oldest first. */
export async function listMissedQuizzes(player: Player, limit = 200): Promise<MissedQuiz[]> {
  const since = await playerSince(player);
  if (!since) return [];
  const owner = ownerClause(player, "a", 3);
  const rows = await query<{ id: string; title: string; topic: string; published_at: Date; question_count: number }>(
    `SELECT q.id, q.title, q.topic, q.published_at,
            (SELECT count(*)::int FROM questions WHERE quiz_id = q.id) AS question_count
       FROM quizzes q
      WHERE q.status = 'published'
        AND q.published_at >= $1::timestamptz - make_interval(secs => $2::double precision / 1000)
        AND q.id <> (SELECT id FROM quizzes WHERE status = 'published' ORDER BY published_at DESC LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.status = 'submitted' AND ${owner.sql})
      ORDER BY q.published_at ASC
      LIMIT ${Number(limit)}`,
    [since, SLOT_MS, ...owner.params],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    topic: r.topic,
    publishedAt: r.published_at,
    questionCount: r.question_count,
  }));
}

export async function countMissedQuizzes(player: Player): Promise<number> {
  if (!player.userId && !player.guestId) return 0;
  return (await listMissedQuizzes(player)).length;
}

/** Questions answered wrongly in the player's official attempts and not answered correctly since. */
export async function listWrongAnswers(player: Player, limit = 50): Promise<WrongAnswer[]> {
  const owner = ownerClause(player, "a", 1);
  const later = ownerClause(player, "b", 1);
  const rows = await query<{
    question_id: string;
    prompt: string;
    quiz_id: string;
    title: string;
    topic: string;
    submitted_at: Date;
  }>(
    `SELECT aa.question_id, qu.prompt, q.id AS quiz_id, q.title, q.topic, a.submitted_at
       FROM quiz_attempts a
       JOIN attempt_answers aa ON aa.attempt_id = a.id AND NOT aa.is_correct
       JOIN questions qu ON qu.id = aa.question_id
       JOIN quizzes q ON q.id = a.quiz_id
      WHERE a.status = 'submitted' AND a.is_official AND ${owner.sql}
        AND NOT EXISTS (
          SELECT 1 FROM quiz_attempts b JOIN attempt_answers ba ON ba.attempt_id = b.id
           WHERE ba.question_id = aa.question_id AND ba.is_correct AND b.status = 'submitted'
             AND b.submitted_at > a.submitted_at AND ${later.sql})
      ORDER BY a.submitted_at DESC, qu.order_index
      LIMIT ${Number(limit)}`,
    owner.params,
  );
  return rows.map((r) => ({
    questionId: r.question_id,
    prompt: r.prompt,
    quizId: r.quiz_id,
    quizTitle: r.title,
    topic: r.topic,
    answeredAt: r.submitted_at,
  }));
}
