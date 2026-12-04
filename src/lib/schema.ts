import { query } from "./db";

/**
 * Schema additions for automatic publishing. They are idempotent and run on their own from the
 * scheduler (and from `npm run db:migrate`), so an existing deployment upgrades itself without
 * anyone running a migration by hand.
 */
const AUTOMATION_SQL = `
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS recycled_at timestamptz;
CREATE INDEX IF NOT EXISTS questions_prompt_lower_idx ON questions (lower(prompt));
CREATE TABLE IF NOT EXISTS app_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;

let ready: Promise<void> | null = null;

/** Runs once per process; `force` re-runs it (migrations, tests that rebuild the schema). */
export function ensureRuntimeSchema(force = false): Promise<void> {
  if (force) ready = null;
  ready ??= (async () => {
    // Sent as one simple-protocol query, which Postgres runs as a single implicit transaction,
    // so the advisory lock serialises concurrent upgrades (several cron calls can start together).
    await query(`SELECT pg_advisory_xact_lock(727273); ${AUTOMATION_SQL}`);
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

export async function getSetting<T>(key: string): Promise<T | null> {
  const rows = await query<{ value: T }>("SELECT value FROM app_settings WHERE key = $1", [key]);
  return rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}
