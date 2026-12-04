/**
 * Open Trivia Database client (https://opentdb.com, content licensed CC BY-SA 4.0).
 *
 * - Multiple-choice questions only, fetched with `encode=url3986` so nothing arrives as HTML entities.
 * - A session token (kept in app_settings by the caller) stops the API repeating questions.
 * - The API allows one request per IP every 5 seconds; callers make at most one request per run.
 */

export const OPENTDB_ATTRIBUTION = "Open Trivia Database (opentdb.com), CC BY-SA 4.0";

/** OpenTDB categories we use, mapped onto the app's topics. */
export const OPENTDB_CATEGORIES: { id: number; topic: string; name: string }[] = [
  { id: 9, topic: "general", name: "General Knowledge" },
  { id: 22, topic: "geography", name: "Geography" },
  { id: 23, topic: "history", name: "History" },
  { id: 17, topic: "science", name: "Science & Nature" },
  { id: 18, topic: "technology", name: "Science: Computers" },
  { id: 27, topic: "nature", name: "Animals" },
  { id: 21, topic: "sports", name: "Sports" },
  { id: 25, topic: "arts", name: "Art" },
  { id: 20, topic: "culture", name: "Mythology" },
];

export interface TriviaQuestion {
  prompt: string;
  correct: string;
  incorrect: string[];
  difficulty: "easy" | "medium" | "hard";
  category: string;
}

export type FetchOutcome =
  | { ok: true; questions: TriviaQuestion[] }
  | { ok: false; reason: "token_empty" | "token_invalid" | "rate_limited" | "no_results" | "error"; detail?: string };

interface RawResult {
  type: string;
  difficulty: string;
  category: string;
  question: string;
  correct_answer: string;
  incorrect_answers: string[];
}

const BASE = "https://opentdb.com";
const dec = (s: string) => {
  try {
    return decodeURIComponent(s).trim();
  } catch {
    return s.trim();
  }
};

/** Decode and sanity-check raw API results; drops anything unusable as a 4-option question. */
export function parseResults(results: RawResult[]): TriviaQuestion[] {
  const out: TriviaQuestion[] = [];
  for (const r of results) {
    if (dec(r.type) !== "multiple") continue;
    const prompt = dec(r.question);
    const correct = dec(r.correct_answer);
    const incorrect = r.incorrect_answers.map(dec).filter(Boolean);
    const labels = [correct, ...incorrect];
    if (!prompt || prompt.length > 300 || !correct || incorrect.length < 1) continue;
    if (new Set(labels.map((l) => l.toLowerCase())).size !== labels.length) continue;
    if (labels.some((l) => l.length > 120)) continue;
    const d = dec(r.difficulty);
    out.push({
      prompt,
      correct,
      incorrect,
      difficulty: d === "easy" || d === "hard" ? d : "medium",
      category: dec(r.category),
    });
  }
  return out;
}

type Fetcher = typeof fetch;

async function getJson(url: string, fetcher: Fetcher): Promise<unknown> {
  const res = await fetcher(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (res.status === 429) return { response_code: 5 };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function requestToken(fetcher: Fetcher = fetch): Promise<string> {
  const body = (await getJson(`${BASE}/api_token.php?command=request`, fetcher)) as { response_code: number; token?: string };
  if (body.response_code !== 0 || !body.token) throw new Error(`token request failed (${body.response_code})`);
  return body.token;
}

export async function resetToken(token: string, fetcher: Fetcher = fetch): Promise<void> {
  await getJson(`${BASE}/api_token.php?command=reset&token=${encodeURIComponent(token)}`, fetcher);
}

export async function fetchQuestions(
  opts: { amount: number; category?: number; token?: string | null },
  fetcher: Fetcher = fetch,
): Promise<FetchOutcome> {
  const params = new URLSearchParams({ amount: String(opts.amount), type: "multiple", encode: "url3986" });
  if (opts.category) params.set("category", String(opts.category));
  if (opts.token) params.set("token", opts.token);
  let body: { response_code: number; results?: RawResult[] };
  try {
    body = (await getJson(`${BASE}/api.php?${params}`, fetcher)) as typeof body;
  } catch (err) {
    return { ok: false, reason: "error", detail: (err as Error).message };
  }
  switch (body.response_code) {
    case 0:
      return { ok: true, questions: parseResults(body.results ?? []) };
    case 1:
      return { ok: false, reason: "no_results" };
    case 3:
      return { ok: false, reason: "token_invalid" };
    case 4:
      return { ok: false, reason: "token_empty" };
    case 5:
      return { ok: false, reason: "rate_limited" };
    default:
      return { ok: false, reason: "error", detail: `response_code ${body.response_code}` };
  }
}
