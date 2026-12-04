import type { PoolClient } from "pg";
import type { Player } from "./auth";
import { query, queryOne, tx } from "./db";
import { isUuid, loadQuiz } from "./quizzes";

export class AttemptError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

interface AttemptRow {
  id: string;
  user_id: string | null;
  guest_id: string | null;
  quiz_id: string;
  started_at: Date;
  submitted_at: Date | null;
  score: number | null;
  total: number | null;
  status: "in_progress" | "submitted";
  is_official: boolean;
  source: string | null;
}

export function ownerClause(player: Player, alias = "a", startParam = 1): { sql: string; params: unknown[] } {
  if (player.userId) return { sql: `${alias}.user_id = $${startParam}`, params: [player.userId] };
  if (player.guestId) return { sql: `(${alias}.user_id IS NULL AND ${alias}.guest_id = $${startParam})`, params: [player.guestId] };
  return { sql: "false", params: [] };
}

export function ownsAttempt(a: Pick<AttemptRow, "user_id" | "guest_id">, p: Player): boolean {
  if (a.user_id) return a.user_id === p.userId;
  return !!p.guestId && a.guest_id === p.guestId;
}

/** Start (or resume) an attempt at a published quiz. */
export async function startAttempt(player: Player, quizId: string, source: string | null) {
  if (!player.userId && !player.guestId) throw new AttemptError("No player identity", 400);
  if (!isUuid(quizId)) throw new AttemptError("Quiz not found", 404);
  const quiz = await queryOne<{ status: string }>("SELECT status FROM quizzes WHERE id = $1", [quizId]);
  if (!quiz || quiz.status !== "published") throw new AttemptError("This quiz is not available", 404);

  const owner = ownerClause(player, "a", 2);
  const existing = await queryOne<AttemptRow>(
    `SELECT a.* FROM quiz_attempts a WHERE a.quiz_id = $1 AND a.status = 'in_progress' AND ${owner.sql}
      ORDER BY a.started_at DESC LIMIT 1`,
    [quizId, ...owner.params],
  );
  const hasOfficial = await queryOne(
    `SELECT 1 FROM quiz_attempts a WHERE a.quiz_id = $1 AND a.is_official AND ${owner.sql}`,
    [quizId, ...owner.params],
  );
  if (existing) return { attemptId: existing.id, practice: !!hasOfficial, resumed: true };

  const row = await queryOne<{ id: string }>(
    `INSERT INTO quiz_attempts (user_id, guest_id, quiz_id, source) VALUES ($1, $2, $3, $4) RETURNING id`,
    [player.userId, player.userId ? null : player.guestId, quizId, source?.slice(0, 32) ?? null],
  );
  return { attemptId: row!.id, practice: !!hasOfficial, resumed: false };
}

export interface SubmitResult {
  attemptId: string;
  score: number;
  total: number;
  isOfficial: boolean;
  alreadySubmitted: boolean;
}

/**
 * Score an attempt using the server's answer keys (FR-05). Idempotent per attempt id:
 * a refresh or retried request returns the original result without re-scoring (FR-13).
 */
export async function submitAttempt(
  attemptId: string,
  player: Player,
  answers: Record<string, string>,
): Promise<SubmitResult> {
  if (!isUuid(attemptId)) throw new AttemptError("Attempt not found", 404);
  return tx(async (c: PoolClient) => {
    const { rows } = await c.query<AttemptRow>("SELECT * FROM quiz_attempts WHERE id = $1 FOR UPDATE", [attemptId]);
    const attempt = rows[0];
    if (!attempt || !ownsAttempt(attempt, player)) throw new AttemptError("Attempt not found", 404);
    if (attempt.status === "submitted") {
      return {
        attemptId,
        score: attempt.score!,
        total: attempt.total!,
        isOfficial: attempt.is_official,
        alreadySubmitted: true,
      };
    }

    const quiz = await loadQuiz(attempt.quiz_id, c);
    if (!quiz) throw new AttemptError("Quiz not found", 404);

    let score = 0;
    for (const q of quiz.questions) {
      const chosen = answers[q.id];
      const option = chosen ? q.options.find((o) => o.id === chosen) : undefined;
      const correct = !!option?.isCorrect;
      if (correct) score++;
      await c.query(
        `INSERT INTO attempt_answers (attempt_id, question_id, selected_option_id, is_correct) VALUES ($1, $2, $3, $4)`,
        [attemptId, q.id, option?.id ?? null, correct],
      );
    }

    // Serialize "first completed attempt" decisions for this player+quiz.
    const ownerKey = attempt.user_id ?? `guest:${attempt.guest_id}`;
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${ownerKey}:${attempt.quiz_id}`]);
    const owner = attempt.user_id
      ? { sql: "user_id = $2", param: attempt.user_id }
      : { sql: "user_id IS NULL AND guest_id = $2", param: attempt.guest_id };
    const prior = await c.query(`SELECT 1 FROM quiz_attempts WHERE quiz_id = $1 AND is_official AND ${owner.sql}`, [
      attempt.quiz_id,
      owner.param,
    ]);
    const isOfficial = prior.rowCount === 0;

    await c.query(
      `UPDATE quiz_attempts SET status = 'submitted', submitted_at = now(), score = $2, total = $3, is_official = $4
        WHERE id = $1`,
      [attemptId, score, quiz.questions.length, isOfficial],
    );
    return { attemptId, score, total: quiz.questions.length, isOfficial, alreadySubmitted: false };
  });
}

export interface AttemptResult {
  attemptId: string;
  quizId: string;
  quizTitle: string;
  score: number;
  total: number;
  isOfficial: boolean;
  submittedAt: Date;
  questions: {
    id: string;
    prompt: string;
    explanation: string;
    selectedOptionId: string | null;
    correctOptionId: string;
    isCorrect: boolean;
    options: { id: string; label: string }[];
  }[];
}

export async function getAttemptResult(attemptId: string, player: Player): Promise<AttemptResult | null> {
  if (!isUuid(attemptId)) return null;
  const attempt = await queryOne<AttemptRow>("SELECT * FROM quiz_attempts WHERE id = $1", [attemptId]);
  if (!attempt || attempt.status !== "submitted" || !ownsAttempt(attempt, player)) return null;
  const quiz = await loadQuiz(attempt.quiz_id);
  if (!quiz) return null;
  const answers = await query<{ question_id: string; selected_option_id: string | null; is_correct: boolean }>(
    "SELECT question_id, selected_option_id, is_correct FROM attempt_answers WHERE attempt_id = $1",
    [attemptId],
  );
  const byQ = new Map(answers.map((a) => [a.question_id, a]));
  return {
    attemptId,
    quizId: quiz.id,
    quizTitle: quiz.title,
    score: attempt.score!,
    total: attempt.total!,
    isOfficial: attempt.is_official,
    submittedAt: attempt.submitted_at!,
    questions: quiz.questions.map((q) => ({
      id: q.id,
      prompt: q.prompt,
      explanation: q.explanation,
      selectedOptionId: byQ.get(q.id)?.selected_option_id ?? null,
      correctOptionId: q.options.find((o) => o.isCorrect)?.id ?? "",
      isCorrect: byQ.get(q.id)?.is_correct ?? false,
      options: q.options.map((o) => ({ id: o.id, label: o.label })),
    })),
  };
}

export interface HistoryEntry {
  attemptId: string;
  quizId: string;
  title: string;
  topic: string;
  score: number;
  total: number;
  isOfficial: boolean;
  submittedAt: Date;
}

export async function listHistory(player: Player, limit = 100): Promise<HistoryEntry[]> {
  const owner = ownerClause(player, "a", 1);
  const rows = await query<{
    id: string;
    quiz_id: string;
    title: string;
    topic: string;
    score: number;
    total: number;
    is_official: boolean;
    submitted_at: Date;
  }>(
    `SELECT a.id, a.quiz_id, q.title, q.topic, a.score, a.total, a.is_official, a.submitted_at
       FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id
      WHERE a.status = 'submitted' AND ${owner.sql}
      ORDER BY a.submitted_at DESC LIMIT ${Number(limit)}`,
    owner.params,
  );
  return rows.map((r) => ({
    attemptId: r.id,
    quizId: r.quiz_id,
    title: r.title,
    topic: r.topic,
    score: r.score,
    total: r.total,
    isOfficial: r.is_official,
    submittedAt: r.submitted_at,
  }));
}

/** Completion timestamps of official attempts, for streaks. */
export async function officialCompletions(player: Player): Promise<Date[]> {
  const owner = ownerClause(player, "a", 1);
  const rows = await query<{ submitted_at: Date }>(
    `SELECT a.submitted_at FROM quiz_attempts a WHERE a.status = 'submitted' AND a.is_official AND ${owner.sql}`,
    owner.params,
  );
  return rows.map((r) => r.submitted_at);
}

/** The player's official result for a quiz, if any (used on the home page). */
export async function officialAttemptFor(player: Player, quizId: string) {
  const owner = ownerClause(player, "a", 2);
  return queryOne<{ id: string; score: number; total: number }>(
    `SELECT a.id, a.score, a.total FROM quiz_attempts a
      WHERE a.quiz_id = $1 AND a.is_official AND a.status = 'submitted' AND ${owner.sql}`,
    [quizId, ...owner.params],
  );
}
