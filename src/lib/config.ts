/** Product configuration. Defaults follow the PRD's recommended MVP decisions (section 19). */

/**
 * Hours between releases (RELEASE_INTERVAL_HOURS, default 5). Slots are aligned to the Unix
 * epoch in UTC, so with 5 hours the clock times shift a little each day (00:00, 05:00, 10:00,
 * 15:00, 20:00, then 01:00 …). Values that divide 24 (1, 2, 3, 4, 6, 8, 12) give fixed daily times.
 */
export function parseIntervalHours(value: string | undefined): number {
  const n = Number(value ?? 5);
  return Number.isFinite(n) && n >= 1 && n <= 48 ? Math.round(n) : 5;
}
export const SLOT_HOURS = parseIntervalHours(process.env.RELEASE_INTERVAL_HOURS);
export const SLOT_MS = SLOT_HOURS * 60 * 60 * 1000;

/** Allowed question count per quiz (PRD §9: 5–10, default 5). */
export const QUIZ_MIN_QUESTIONS = Number(process.env.QUIZ_MIN_QUESTIONS ?? 5);
export const QUIZ_MAX_QUESTIONS = Number(process.env.QUIZ_MAX_QUESTIONS ?? 10);
export const QUIZ_DEFAULT_QUESTIONS = 5;

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;

/** A question is flagged as a repeat if a similar one was published within this window. */
export const REPEAT_WINDOW_DAYS = 30;

export const TOPICS = [
  "geography",
  "history",
  "science",
  "technology",
  "culture",
  "language",
  "nature",
  "sports",
  "arts",
  "general",
] as const;
export type Topic = (typeof TOPICS)[number];

export const SITE_NAME = "World Knowledge Quiz";

export function siteUrl(): string {
  return (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export const PUSH_TITLE = "A new world quiz is ready!";
export const PUSH_BODY = "A fresh set of questions is waiting. Test your knowledge now.";

/** "every 5 hours" / "every hour" — for copy shown to players. */
export function intervalLabel(): string {
  return SLOT_HOURS === 1 ? "every hour" : `every ${SLOT_HOURS} hours`;
}

/**
 * Automatic question supply. When on (default), the app keeps AUTO_POOL_TARGET approved quizzes
 * in reserve by pulling questions from Open Trivia DB, then the built-in question bank, and as a
 * last resort re-running older quizzes, so a release slot never goes empty.
 */
export const AUTO_SOURCING = !/^(0|false|off|no)$/i.test(process.env.AUTO_SOURCING ?? "true");
export const AUTO_POOL_TARGET = Math.max(1, Number(process.env.AUTO_POOL_TARGET ?? 3) || 3);

/** Push delivery retry policy for transient errors (429 / 5xx / network). */
export const PUSH_MAX_ATTEMPTS = 3;
