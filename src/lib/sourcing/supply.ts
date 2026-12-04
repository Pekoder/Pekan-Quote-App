import type { PoolClient } from "pg";
import { AUTO_POOL_TARGET, AUTO_SOURCING, QUIZ_DEFAULT_QUESTIONS } from "../config";
import { pool, query, tx } from "../db";
import { log } from "../log";
import { loadQuiz, toQuizInput, writeQuizContent } from "../quizzes";
import { getSetting, setSetting } from "../schema";
import { topicMeta } from "../topics";
import { promptSimilarity, SIMILARITY_THRESHOLD, validateQuizForPublish, type QuestionInput } from "../validation";
import { SEED_QUIZZES } from "./bank";
import { enrichmentEnabled, enrichQuestions, type Enrichment } from "./enrich";
import {
  fetchQuestions,
  OPENTDB_ATTRIBUTION,
  OPENTDB_CATEGORIES,
  requestToken,
  resetToken,
  type TriviaQuestion,
} from "./opentdb";

export type QuizSource = "manual" | "opentdb" | "bank" | "recycled";

export type SupplyOutcome =
  | { status: "disabled" | "busy" }
  | { status: "full"; reserve: number }
  | { status: "created"; reserve: number; quizId: string; source: QuizSource }
  | { status: "waiting"; reserve: number; reason: string };

export interface SupplyDeps {
  fetcher?: typeof fetch;
  enrich?: (qs: TriviaQuestion[], topicLabel: string) => Promise<Enrichment | null>;
  now?: Date;
}

const LOCK_KEY = 727274;
const S_TOKEN = "opentdb.token";
const S_ROTATION = "opentdb.rotation";
const S_BACKOFF = "opentdb.backoff_until";

/**
 * Keeps AUTO_POOL_TARGET approved quizzes in reserve so every release slot has something to
 * publish, with nobody needing to write questions. Creates at most one quiz per call (the
 * scheduler calls it every minute or so), in this order:
 *
 *  1. Open Trivia DB (optionally polished by Claude), when the API is reachable.
 *  2. Unused questions from the built-in bank — only when the reserve is empty.
 *  3. An "encore" of the quiz that was shown longest ago — only when the reserve is empty.
 *
 * Quizzes written by an admin always publish before automatic ones (see pickQuizForSlot).
 */
export async function ensureQuizSupply(deps: SupplyDeps = {}): Promise<SupplyOutcome> {
  if (!AUTO_SOURCING) return { status: "disabled" };
  const client = await pool().connect();
  try {
    const { rows } = await client.query<{ ok: boolean }>("SELECT pg_try_advisory_lock($1) AS ok", [LOCK_KEY]);
    if (!rows[0].ok) return { status: "busy" };
    try {
      return await supplyLocked(deps);
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
    }
  } finally {
    client.release();
  }
}

export async function reserveCount(): Promise<number> {
  const rows = await query<{ n: number }>("SELECT count(*)::int AS n FROM quizzes WHERE status = 'approved'");
  return rows[0].n;
}

async function supplyLocked(deps: SupplyDeps): Promise<SupplyOutcome> {
  const now = deps.now ?? new Date();
  const reserve = await reserveCount();
  if (reserve >= AUTO_POOL_TARGET) return { status: "full", reserve };

  let reason = "";
  const backoff = await getSetting<string>(S_BACKOFF);
  if (backoff && new Date(backoff) > now) {
    reason = `Open Trivia DB paused until ${backoff}`;
  } else {
    const result = await fromOpenTdb(deps, now);
    if ("quizId" in result) return { status: "created", reserve: reserve + 1, quizId: result.quizId, source: "opentdb" };
    reason = result.reason;
  }

  // The API didn't deliver. Only dig into the fallbacks when nothing at all is left to publish.
  if (reserve > 0) return { status: "waiting", reserve, reason };

  const bankId = await fromBank();
  if (bankId) return { status: "created", reserve: 1, quizId: bankId, source: "bank" };
  const encoreId = await fromRecycle(now);
  if (encoreId) return { status: "created", reserve: 1, quizId: encoreId, source: "recycled" };
  log.error("sourcing.empty", { reason });
  return { status: "waiting", reserve, reason: `${reason}; no fallback content available` };
}

async function pause(now: Date, minutes: number, why: string) {
  const until = new Date(now.getTime() + minutes * 60_000).toISOString();
  await setSetting(S_BACKOFF, until);
  log.warn("sourcing.opentdb_paused", { why, until });
}

async function fromOpenTdb(deps: SupplyDeps, now: Date): Promise<{ quizId: string } | { reason: string }> {
  const fetcher = deps.fetcher ?? fetch;
  const rotation = (await getSetting<number>(S_ROTATION)) ?? 0;
  const category = OPENTDB_CATEGORIES[rotation % OPENTDB_CATEGORIES.length];
  await setSetting(S_ROTATION, rotation + 1);

  let token = await getSetting<string>(S_TOKEN);
  try {
    if (!token) {
      token = await requestToken(fetcher);
      await setSetting(S_TOKEN, token);
    }
  } catch (err) {
    await pause(now, 10, (err as Error).message);
    return { reason: `Open Trivia DB unreachable: ${(err as Error).message}` };
  }

  const res = await fetchQuestions({ amount: QUIZ_DEFAULT_QUESTIONS + 5, category: category.id, token }, fetcher);
  if (!res.ok) {
    switch (res.reason) {
      case "token_invalid":
        await setSetting(S_TOKEN, null);
        break;
      case "token_empty": // every question in the database has been served to this token
        await resetToken(token, fetcher).catch(() => {});
        break;
      case "rate_limited":
        await pause(now, 1, "rate limited");
        break;
      case "error":
        await pause(now, 10, res.detail ?? "error");
        break;
      case "no_results": // too few unseen questions left in this category; the rotation moves on
        break;
    }
    return { reason: `Open Trivia DB: ${res.reason}${res.detail ? ` (${res.detail})` : ""}` };
  }

  let candidates = await dropKnown(res.questions);
  const label = topicMeta(category.topic).label;
  let title = autoTitle(label, rotation);
  let description = `${QUIZ_DEFAULT_QUESTIONS} quick questions on ${label.toLowerCase()} — how many can you get?`;
  const explanations = new Map<TriviaQuestion, string>();

  if (candidates.length >= QUIZ_DEFAULT_QUESTIONS && (deps.enrich || enrichmentEnabled())) {
    const enrichment = await (deps.enrich ?? enrichQuestions)(candidates, label);
    if (enrichment) {
      const byIndex = new Map(enrichment.questions.map((e) => [e.index, e]));
      const kept = candidates.filter((_, i) => byIndex.get(i)?.keep !== false);
      candidates.forEach((q, i) => {
        const text = byIndex.get(i)?.explanation?.trim();
        if (text) explanations.set(q, text.slice(0, 400));
      });
      if (kept.length >= QUIZ_DEFAULT_QUESTIONS) {
        candidates = kept;
        if (enrichment.title.trim()) title = enrichment.title.trim().slice(0, 60);
        if (enrichment.description.trim()) description = enrichment.description.trim().slice(0, 160);
      }
    }
  }

  if (candidates.length < QUIZ_DEFAULT_QUESTIONS) {
    return { reason: `Open Trivia DB returned only ${candidates.length} new usable questions` };
  }

  const questions: QuestionInput[] = candidates.slice(0, QUIZ_DEFAULT_QUESTIONS).map((q) => ({
    prompt: q.prompt,
    explanation: explanations.get(q) ?? `The correct answer is ${q.correct}.`,
    sourceReference: `${OPENTDB_ATTRIBUTION} — ${q.category}`,
    topic: category.topic,
    difficulty: q.difficulty,
    options: shuffle([
      { label: q.correct, isCorrect: true },
      ...q.incorrect.map((label) => ({ label, isCorrect: false })),
    ]),
  }));
  const quizId = await insertApproved({ title, description, topic: category.topic, questions }, "opentdb");
  return quizId ? { quizId } : { reason: "generated quiz failed validation" };
}

/** Remove questions we've already used (exact match) and near-duplicates within the batch. */
async function dropKnown(qs: TriviaQuestion[]): Promise<TriviaQuestion[]> {
  if (qs.length === 0) return qs;
  const existing = await query<{ p: string }>(
    "SELECT lower(prompt) AS p FROM questions WHERE lower(prompt) = ANY($1::text[])",
    [qs.map((q) => q.prompt.toLowerCase())],
  );
  const seen = new Set(existing.map((r) => r.p));
  const out: TriviaQuestion[] = [];
  for (const q of qs) {
    if (seen.has(q.prompt.toLowerCase())) continue;
    if (out.some((o) => promptSimilarity(o.prompt, q.prompt) >= SIMILARITY_THRESHOLD)) continue;
    out.push(q);
  }
  return out;
}

const TITLE_STYLES = ["Quick Five", "Brain Teasers", "Showdown", "Challenge", "Trivia Sprint", "Deep Dive"];
export function autoTitle(label: string, n: number): string {
  return `${label} ${TITLE_STYLES[Math.floor(n / OPENTDB_CATEGORIES.length) % TITLE_STYLES.length]}`;
}

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Validate, then store as an approved quiz in the pool. Returns null if it fails validation. */
async function insertApproved(
  quiz: { title: string; description: string; topic: string; questions: QuestionInput[] },
  source: QuizSource,
  write?: (c: PoolClient, id: string) => Promise<void>,
): Promise<string | null> {
  const issues = validateQuizForPublish(quiz);
  if (issues.length) {
    log.error("sourcing.invalid_generated_quiz", { source, issues: issues.map((i) => i.message) });
    return null;
  }
  const id = await tx(async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO quizzes (title, status, approved_at, source) VALUES ($1, 'approved', now(), $2) RETURNING id`,
      [quiz.title, source],
    );
    await writeQuizContent(c, rows[0].id, { ...quiz, difficulty: "mixed" });
    await write?.(c, rows[0].id);
    return rows[0].id;
  });
  log.info("sourcing.quiz_created", { quizId: id, source, title: quiz.title });
  return id;
}

/** Five questions from the built-in bank that have never been used, preferring one theme. */
async function fromBank(): Promise<string | null> {
  const all = SEED_QUIZZES.flatMap((sq) => sq.questions.map((q) => ({ sq, q })));
  const used = new Set(
    (
      await query<{ p: string }>("SELECT lower(prompt) AS p FROM questions WHERE lower(prompt) = ANY($1::text[])", [
        all.map(({ q }) => q[0].toLowerCase()),
      ])
    ).map((r) => r.p),
  );
  const unused = all.filter(({ q }) => !used.has(q[0].toLowerCase()));
  if (unused.length < QUIZ_DEFAULT_QUESTIONS) return null;

  const counts = new Map<string, number>();
  for (const u of unused) counts.set(u.sq.title, (counts.get(u.sq.title) ?? 0) + 1);
  const themed = [...counts].find(([, n]) => n >= QUIZ_DEFAULT_QUESTIONS);
  const picked = (themed ? unused.filter((u) => u.sq.title === themed[0]) : unused).slice(0, QUIZ_DEFAULT_QUESTIONS);
  const base = themed ? picked[0].sq : null;

  return insertApproved(
    {
      title: base?.title ?? "World Facts Mix",
      description: base?.description ?? "A mixed bag of questions from around the world.",
      topic: base?.topic ?? "general",
      questions: picked.map(({ sq, q: [prompt, options, correct, explanation, source, difficulty] }) => ({
        prompt,
        explanation,
        sourceReference: source,
        topic: sq.topic,
        difficulty,
        options: options.map((label, i) => ({ label, isCorrect: i === correct })),
      })),
    },
    "bank",
  );
}

/** Last resort: re-run the original quiz that was shown longest ago (never the one live right now). */
async function fromRecycle(now: Date): Promise<string | null> {
  const rows = await query<{ id: string }>(
    `SELECT q.id
       FROM quizzes q
      WHERE q.status = 'published' AND q.source <> 'recycled'
        AND q.id <> (SELECT id FROM quizzes WHERE status = 'published' ORDER BY published_at DESC LIMIT 1)
      ORDER BY coalesce(q.recycled_at, q.published_at) ASC
      LIMIT 1`,
  );
  if (!rows[0]) return null;
  const original = await loadQuiz(rows[0].id);
  if (!original) return null;
  const input = toQuizInput(original);
  return insertApproved(
    {
      title: original.title.startsWith("Encore: ") ? original.title : `Encore: ${original.title}`,
      description: original.description,
      topic: original.topic,
      questions: input.questions,
    },
    "recycled",
    async (c) => {
      await c.query("UPDATE quizzes SET recycled_at = $2 WHERE id = $1", [original.id, now]);
    },
  );
}
