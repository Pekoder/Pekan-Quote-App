import { query, queryOne, type Queryable, pool } from "./db";
import type { QuizInput } from "./validation";

export type QuizStatus = "draft" | "in_review" | "approved" | "published" | "retired";

export interface QuizRow {
  id: string;
  title: string;
  description: string;
  topic: string;
  difficulty: string;
  status: QuizStatus;
  scheduled_at: Date | null;
  published_at: Date | null;
  approved_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface FullOption {
  id: string;
  label: string;
  isCorrect: boolean;
}

export interface FullQuestion {
  id: string;
  prompt: string;
  explanation: string;
  sourceReference: string;
  topic: string;
  difficulty: string;
  options: FullOption[];
}

export interface FullQuiz extends QuizRow {
  questions: FullQuestion[];
}

/** What players receive before submitting: no answer keys, explanations or sources. */
export interface PublicQuiz {
  id: string;
  title: string;
  description: string;
  topic: string;
  publishedAt: string | null;
  questions: { id: string; prompt: string; topic: string; options: { id: string; label: string }[] }[];
}

export async function loadQuiz(id: string, client: Queryable = pool()): Promise<FullQuiz | null> {
  if (!isUuid(id)) return null;
  const quiz = await queryOne<QuizRow>("SELECT * FROM quizzes WHERE id = $1", [id], client);
  if (!quiz) return null;
  const rows = await query<{
    q_id: string;
    prompt: string;
    explanation: string;
    source_reference: string;
    topic: string;
    difficulty: string;
    o_id: string | null;
    label: string | null;
    is_correct: boolean | null;
  }>(
    `SELECT q.id AS q_id, q.prompt, q.explanation, q.source_reference, q.topic, q.difficulty,
            o.id AS o_id, o.label, o.is_correct
       FROM questions q LEFT JOIN answer_options o ON o.question_id = q.id
      WHERE q.quiz_id = $1
      ORDER BY q.order_index, o.order_index`,
    [id],
    client,
  );
  const questions: FullQuestion[] = [];
  const byId = new Map<string, FullQuestion>();
  for (const r of rows) {
    let q = byId.get(r.q_id);
    if (!q) {
      q = {
        id: r.q_id,
        prompt: r.prompt,
        explanation: r.explanation,
        sourceReference: r.source_reference,
        topic: r.topic,
        difficulty: r.difficulty,
        options: [],
      };
      byId.set(r.q_id, q);
      questions.push(q);
    }
    if (r.o_id) q.options.push({ id: r.o_id, label: r.label!, isCorrect: r.is_correct! });
  }
  return { ...quiz, questions };
}

export function toPublicQuiz(q: FullQuiz): PublicQuiz {
  return {
    id: q.id,
    title: q.title,
    description: q.description,
    topic: q.topic,
    publishedAt: q.published_at?.toISOString() ?? null,
    questions: q.questions.map((qq) => ({
      id: qq.id,
      prompt: qq.prompt,
      topic: qq.topic,
      options: qq.options.map((o) => ({ id: o.id, label: o.label })),
    })),
  };
}

export function toQuizInput(q: FullQuiz): QuizInput {
  return {
    title: q.title,
    description: q.description,
    questions: q.questions.map((qq) => ({
      prompt: qq.prompt,
      explanation: qq.explanation,
      sourceReference: qq.sourceReference,
      topic: qq.topic,
      difficulty: qq.difficulty,
      options: qq.options.map((o) => ({ label: o.label, isCorrect: o.isCorrect })),
    })),
  };
}

/** The newest published quiz is "current"; older ones stay playable in the archive. */
export async function getCurrentQuiz(): Promise<(QuizRow & { question_count: number }) | null> {
  return queryOne(
    `SELECT q.*, (SELECT count(*)::int FROM questions WHERE quiz_id = q.id) AS question_count
       FROM quizzes q WHERE status = 'published'
      ORDER BY published_at DESC LIMIT 1`,
  );
}

export async function listPublished(limit = 50, offset = 0) {
  return query<QuizRow & { question_count: number }>(
    `SELECT q.*, (SELECT count(*)::int FROM questions WHERE quiz_id = q.id) AS question_count
       FROM quizzes q WHERE status = 'published'
      ORDER BY published_at DESC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
}

/** Replace a quiz's metadata and questions. Caller must hold the transaction. */
export async function writeQuizContent(
  client: Queryable,
  quizId: string,
  input: QuizInput & { topic: string; difficulty: string },
) {
  await client.query(
    `UPDATE quizzes SET title = $2, description = $3, topic = $4, difficulty = $5, updated_at = now() WHERE id = $1`,
    [quizId, input.title.trim(), (input.description ?? "").trim(), input.topic, input.difficulty],
  );
  await client.query("DELETE FROM questions WHERE quiz_id = $1", [quizId]);
  for (const [qi, q] of input.questions.entries()) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO questions (quiz_id, prompt, explanation, source_reference, topic, difficulty, order_index)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        quizId,
        q.prompt.trim(),
        q.explanation.trim(),
        q.sourceReference.trim(),
        q.topic || input.topic,
        ["easy", "medium", "hard"].includes(q.difficulty ?? "") ? q.difficulty : "medium",
        qi,
      ],
    );
    for (const [oi, o] of q.options.entries()) {
      await client.query(
        "INSERT INTO answer_options (question_id, label, is_correct, order_index) VALUES ($1, $2, $3, $4)",
        [rows[0].id, o.label.trim(), o.isCorrect, oi],
      );
    }
  }
}

export function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
