import { describe, expect, it } from "vitest";
import { isSlotBoundary, nextSlot, slotStart, upcomingSlots } from "@/lib/schedule";
import { computeStreak } from "@/lib/streaks";
import { promptSimilarity, validateQuizForPublish, type QuizInput } from "@/lib/validation";
import { sanitizeProps } from "@/lib/analytics";

describe("release schedule (fixed even-hour UTC slots)", () => {
  it("floors to the containing two-hour slot", () => {
    expect(slotStart(new Date("2026-12-03T21:37:12Z")).toISOString()).toBe("2026-12-03T20:00:00.000Z");
    expect(slotStart(new Date("2026-12-03T00:00:00Z")).toISOString()).toBe("2026-12-03T00:00:00.000Z");
    expect(slotStart(new Date("2026-12-03T01:59:59.999Z")).toISOString()).toBe("2026-12-03T00:00:00.000Z");
  });

  it("computes the next slot across midnight", () => {
    expect(nextSlot(new Date("2026-12-03T23:10:00Z")).toISOString()).toBe("2026-12-04T00:00:00.000Z");
    expect(nextSlot(new Date("2026-12-03T22:00:00Z")).toISOString()).toBe("2026-12-04T00:00:00.000Z");
  });

  it("lists upcoming boundaries", () => {
    const slots = upcomingSlots(3, new Date("2026-12-03T21:00:00Z"));
    expect(slots.map((s) => s.toISOString())).toEqual([
      "2026-12-03T22:00:00.000Z",
      "2026-12-04T00:00:00.000Z",
      "2026-12-04T02:00:00.000Z",
    ]);
    expect(slots.every(isSlotBoundary)).toBe(true);
    expect(isSlotBoundary(new Date("2026-12-03T21:00:00Z"))).toBe(false);
  });
});

function question(overrides: Partial<QuizInput["questions"][number]> = {}, i = 0) {
  return {
    prompt: `Question number ${i} about place ${"abcdefghij"[i]}?`,
    explanation: "Because.",
    sourceReference: "Atlas",
    options: [
      { label: "A", isCorrect: true },
      { label: "B", isCorrect: false },
    ],
    ...overrides,
  };
}
const quiz = (qs = Array.from({ length: 5 }, (_, i) => question({}, i))): QuizInput => ({ title: "Test", questions: qs });

describe("publication validation (FR-12)", () => {
  it("accepts a complete quiz", () => {
    expect(validateQuizForPublish(quiz())).toEqual([]);
  });

  it("rejects missing answer key, explanation and source", () => {
    const qs = Array.from({ length: 5 }, (_, i) => question({}, i));
    qs[1] = question({ options: [{ label: "A", isCorrect: false }, { label: "B", isCorrect: false }] }, 1);
    qs[2] = question({ explanation: "  " }, 2);
    qs[3] = question({ sourceReference: "" }, 3);
    const issues = validateQuizForPublish(quiz(qs));
    expect(issues).toContainEqual({ question: 2, message: "No correct answer marked." });
    expect(issues).toContainEqual({ question: 3, message: "Missing explanation." });
    expect(issues).toContainEqual({ question: 4, message: "Missing source/reference." });
  });

  it("rejects multiple correct answers, duplicate options and wrong question counts", () => {
    const qs = Array.from({ length: 4 }, (_, i) => question({}, i));
    qs[0] = question({ options: [{ label: "A", isCorrect: true }, { label: "a", isCorrect: true }] }, 0);
    const messages = validateQuizForPublish(quiz(qs)).map((i) => i.message);
    expect(messages).toContain("More than one correct answer marked.");
    expect(messages).toContain("Answer options must be distinct.");
    expect(messages.some((m) => m.startsWith("Quiz must have between 5 and 10"))).toBe(true);
  });

  it("flags near-duplicate prompts", () => {
    expect(promptSimilarity("What is the capital of Australia?", "What's the capital city of Australia?")).toBeGreaterThan(0.6);
    expect(promptSimilarity("What is the capital of Australia?", "Who painted the Mona Lisa?")).toBe(0);
  });
});

describe("streaks (FR-10)", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  it("counts consecutive days ending today", () => {
    const s = computeStreak(
      [new Date("2026-12-01T10:00:00Z"), new Date("2026-12-02T10:00:00Z"), new Date("2026-12-03T09:00:00Z"), new Date("2026-12-03T11:00:00Z")],
      "UTC",
      now,
    );
    expect(s).toEqual({ current: 3, longest: 3, playedToday: true, daysPlayed: 3 });
  });

  it("keeps the streak alive until the end of today", () => {
    const s = computeStreak([new Date("2026-12-01T10:00:00Z"), new Date("2026-12-02T10:00:00Z")], "UTC", now);
    expect(s.current).toBe(2);
    expect(s.playedToday).toBe(false);
  });

  it("breaks after a missed day and tracks the longest run", () => {
    const s = computeStreak(
      ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-12-01"].map((d) => new Date(`${d}T10:00:00Z`)),
      "UTC",
      now,
    );
    expect(s.current).toBe(0);
    expect(s.longest).toBe(4);
  });

  it("uses the player's timezone for day boundaries", () => {
    // 23:30 UTC on Dec 2 is already Dec 3 in Lagos (UTC+1).
    const s = computeStreak([new Date("2026-12-02T23:30:00Z")], "Africa/Lagos", now);
    expect(s.playedToday).toBe(true);
    expect(computeStreak([new Date("2026-12-02T23:30:00Z")], "UTC", now).playedToday).toBe(false);
  });
});

describe("analytics", () => {
  it("drops unknown events and non-whitelisted properties", () => {
    expect(sanitizeProps("hack", { a: 1 })).toBeNull();
    expect(sanitizeProps("quiz_viewed", { quiz_id: "q", email: "x@y.z", source: "push" })).toEqual({ quiz_id: "q", source: "push" });
  });
});

describe("release interval", () => {
  it("defaults to five hours and rejects nonsense", async () => {
    const { parseIntervalHours } = await import("@/lib/config");
    expect(parseIntervalHours(undefined)).toBe(5);
    expect(parseIntervalHours("3")).toBe(3);
    expect(parseIntervalHours("0")).toBe(5);
    expect(parseIntervalHours("abc")).toBe(5);
  });
});

describe("Open Trivia DB client", async () => {
  const { fetchQuestions, parseResults } = await import("@/lib/sourcing/opentdb");
  const enc = encodeURIComponent;
  const raw = (q: string, correct: string, wrong: string[], extra: Record<string, string> = {}) => ({
    type: enc(extra.type ?? "multiple"),
    difficulty: enc(extra.difficulty ?? "easy"),
    category: enc("Geography"),
    question: enc(q),
    correct_answer: enc(correct),
    incorrect_answers: wrong.map(enc),
  });

  it("decodes url3986 text and drops unusable questions", () => {
    const out = parseResults([
      raw("What's the capital of Côte d'Ivoire?", "Yamoussoukro", ["Abidjan", "Bouaké", "San-Pédro"]),
      raw("True or false?", "True", ["False"], { type: "boolean" }),
      raw("Duplicate options?", "Paris", ["paris", "Lyon"]),
      raw("", "x", ["y"]),
    ]);
    expect(out).toEqual([
      {
        prompt: "What's the capital of Côte d'Ivoire?",
        correct: "Yamoussoukro",
        incorrect: ["Abidjan", "Bouaké", "San-Pédro"],
        difficulty: "easy",
        category: "Geography",
      },
    ]);
  });

  it("maps API response codes to outcomes", async () => {
    const reply = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    expect(await fetchQuestions({ amount: 5 }, reply({ response_code: 4, results: [] }))).toMatchObject({ ok: false, reason: "token_empty" });
    expect(await fetchQuestions({ amount: 5 }, reply({ response_code: 5 }))).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(await fetchQuestions({ amount: 5 }, reply({}, 429))).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(await fetchQuestions({ amount: 5 }, reply({}, 503))).toMatchObject({ ok: false, reason: "error" });
    const ok = await fetchQuestions({ amount: 5 }, reply({ response_code: 0, results: [raw("Q?", "A", ["B", "C", "D"])] }));
    expect(ok).toMatchObject({ ok: true, questions: [{ prompt: "Q?", correct: "A" }] });
  });

  it("asks for multiple-choice questions in a category with the session token", async () => {
    let url = "";
    const spy = (async (u: string) => {
      url = u;
      return new Response(JSON.stringify({ response_code: 1 }));
    }) as unknown as typeof fetch;
    await fetchQuestions({ amount: 10, category: 22, token: "tok" }, spy);
    const params = new URL(url).searchParams;
    expect(Object.fromEntries(params)).toEqual({ amount: "10", type: "multiple", encode: "url3986", category: "22", token: "tok" });
  });
});
