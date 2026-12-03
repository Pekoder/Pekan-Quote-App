/** Product configuration. Defaults follow the PRD's recommended MVP decisions (section 19). */

/** Releases happen on fixed even-hour UTC boundaries: 00:00, 02:00, 04:00 ... */
export const SLOT_HOURS = 2;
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

/** Push delivery retry policy for transient errors (429 / 5xx / network). */
export const PUSH_MAX_ATTEMPTS = 3;
