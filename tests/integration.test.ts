/*
 * Integration tests against a real PostgreSQL database (the schema is wiped!).
 * Run with: TEST_DATABASE_URL=postgres://.../wkq_test npm test
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;
if (TEST_DB) process.env.DATABASE_URL = TEST_DB;

const d = TEST_DB ? describe : describe.skip;

d("database flows", async () => {
  const { closePool, query, queryOne, tx } = await import("@/lib/db");
  const { migrate } = await import("../scripts/migrate");
  const { writeQuizContent } = await import("@/lib/quizzes");
  const { runSchedulerTick, publishNow } = await import("@/lib/publisher");
  const { processNotificationQueue } = await import("@/lib/push");
  const { startAttempt, submitAttempt, getAttemptResult } = await import("@/lib/attempts");
  const { ensureQuizSupply } = await import("@/lib/sourcing/supply");
  const { listMissedQuizzes, listWrongAnswers } = await import("@/lib/catchup");

  async function reset() {
    await query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await migrate();
  }

  async function makeQuiz(status: string, opts: { broken?: boolean; title?: string; source?: string } = {}) {
    return tx(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        "INSERT INTO quizzes (title, status, approved_at, source) VALUES ($1, $2, now(), $3) RETURNING id",
        [opts.title ?? "Quiz", status, opts.source ?? "manual"],
      );
      await writeQuizContent(c, rows[0].id, {
        title: opts.title ?? "Quiz",
        topic: "general",
        difficulty: "mixed",
        questions: Array.from({ length: 5 }, (_, i) => ({
          prompt: `Distinct question ${"abcde"[i]} prompt?`,
          explanation: opts.broken && i === 2 ? "" : "Explained.",
          sourceReference: "Ref",
          options: [
            { label: "Right", isCorrect: true },
            { label: "Wrong", isCorrect: false },
            { label: "Also wrong", isCorrect: false },
          ],
        })),
      });
      return rows[0].id;
    });
  }

  async function addSubscription(n: number) {
    for (let i = 0; i < n; i++) {
      await query("INSERT INTO push_subscriptions (guest_id, endpoint, p256dh, auth) VALUES (gen_random_uuid(), $1, 'k', 'a')", [
        `https://push.example/${i}`,
      ]);
    }
  }

  beforeEach(reset);
  afterAll(closePool);

  const at = (iso: string) => new Date(iso);

  it("publishes an approved quiz when its slot is due, exactly once", async () => {
    const quizId = await makeQuiz("approved");
    await addSubscription(3);

    const first = await runSchedulerTick(at("2026-12-03T10:00:30Z"));
    expect(first).toMatchObject({ status: "published", quizId, enqueued: 3, slot: "2026-12-03T10:00:00.000Z" });

    // Scheduler running again (or concurrently) must not republish or re-notify.
    const again = await Promise.all([1, 2, 3].map(() => runSchedulerTick(at("2026-12-03T10:05:00Z"))));
    for (const r of again) expect(["already_published", "busy"]).toContain(r.status);

    const quiz = await queryOne<{ status: string }>("SELECT status FROM quizzes WHERE id = $1", [quizId]);
    expect(quiz!.status).toBe("published");
    expect((await queryOne<{ n: number }>("SELECT count(*)::int n FROM notification_log"))!.n).toBe(3);
  });

  it("handles fully concurrent ticks for a fresh slot without duplicates", async () => {
    await makeQuiz("approved", { title: "A" });
    await makeQuiz("approved", { title: "B" });
    await addSubscription(2);
    const results = await Promise.all(Array.from({ length: 8 }, () => runSchedulerTick(at("2026-12-03T12:00:10Z"))));
    expect(results.filter((r) => r.status === "published")).toHaveLength(1);
    expect((await queryOne<{ n: number }>("SELECT count(*)::int n FROM quizzes WHERE status = 'published'"))!.n).toBe(1);
    expect((await queryOne<{ n: number }>("SELECT count(*)::int n FROM notification_log"))!.n).toBe(2);
  });

  it("prefers the quiz assigned to the slot over the pool", async () => {
    await makeQuiz("approved", { title: "Pool" });
    const assigned = await makeQuiz("approved", { title: "Assigned" });
    await query("INSERT INTO release_slots (scheduled_at, quiz_id) VALUES ($1, $2)", [at("2026-12-03T14:00:00Z"), assigned]);
    const r = await runSchedulerTick(at("2026-12-03T14:00:05Z"));
    expect(r).toMatchObject({ status: "published", quizId: assigned });
  });

  it("never publishes drafts or invalid quizzes; retries while the slot is open", async () => {
    await makeQuiz("draft");
    const broken = await makeQuiz("approved", { broken: true });
    const r = await runSchedulerTick(at("2026-12-03T16:00:00Z"));
    expect(r.status).toBe("no_quiz");
    expect((await queryOne<{ status: string }>("SELECT status FROM quizzes WHERE id = $1", [broken]))!.status).toBe("approved");

    // A quiz approved later in the same slot is picked up by the next tick.
    const good = await makeQuiz("approved");
    expect(await runSchedulerTick(at("2026-12-03T16:40:00Z"))).toMatchObject({ status: "published", quizId: good });
    const slot = await queryOne<{ retry_count: number }>("SELECT retry_count FROM release_slots WHERE scheduled_at = $1", [
      at("2026-12-03T16:00:00Z"),
    ]);
    expect(slot!.retry_count).toBe(1);
  });

  it("marks stale slots missed instead of back-filling them", async () => {
    const assigned = await makeQuiz("approved");
    await query("INSERT INTO release_slots (scheduled_at, quiz_id) VALUES ($1, $2)", [at("2026-12-03T02:00:00Z"), assigned]);
    // Scheduler was down until 08:30 — only the 08:00 slot is published, using the freed quiz.
    const r = await runSchedulerTick(at("2026-12-03T08:30:00Z"));
    expect(r).toMatchObject({ status: "published", slot: "2026-12-03T08:00:00.000Z", quizId: assigned });
    const old = await queryOne<{ status: string }>("SELECT status FROM release_slots WHERE scheduled_at = $1", [at("2026-12-03T02:00:00Z")]);
    expect(old!.status).toBe("missed");
  });

  it("admin publish-now fills the current slot so the scheduler doesn't double-publish", async () => {
    const a = await makeQuiz("approved", { title: "Now" });
    await makeQuiz("approved", { title: "Later" });
    await publishNow(a, at("2026-12-03T18:10:00Z"));
    expect((await runSchedulerTick(at("2026-12-03T18:11:00Z"))).status).toBe("already_published");
    await expect(publishNow(await makeQuiz("draft"))).rejects.toThrow(/approved/);
  });

  it("delivers queued pushes once, retries transient errors and expires dead subscriptions", async () => {
    await makeQuiz("approved");
    await addSubscription(3);
    await runSchedulerTick(at("2026-12-03T20:00:00Z"));

    const sent: string[] = [];
    const sender = async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith("/1")) throw Object.assign(new Error("gone"), { statusCode: 410 });
      if (sub.endpoint.endsWith("/2")) throw Object.assign(new Error("busy"), { statusCode: 503 });
      sent.push(sub.endpoint);
    };
    const stats = await processNotificationQueue({ sender });
    expect(stats).toEqual({ sent: 1, retry: 1, failed: 0, expired: 1 });

    // Re-running does not resend delivered notifications (retry is scheduled in the future).
    await processNotificationQueue({ sender });
    expect(sent).toEqual(["https://push.example/0"]);

    const rows = await query<{ status: string; error_code: string | null }>(
      "SELECT n.status, n.error_code FROM notification_log n JOIN push_subscriptions s ON s.id = n.subscription_id ORDER BY s.endpoint",
    );
    expect(rows.map((r) => r.status)).toEqual(["sent", "expired", "retry"]);
    expect((await queryOne<{ active: boolean }>("SELECT active FROM push_subscriptions WHERE endpoint LIKE '%/1'"))!.active).toBe(false);
  });

  it("scores on the server and is idempotent per attempt; only the first completion is official", async () => {
    const quizId = await makeQuiz("approved");
    await runSchedulerTick(new Date());
    const guest = { userId: null, guestId: "00000000-0000-4000-8000-000000000001" };
    const other = { userId: null, guestId: "00000000-0000-4000-8000-000000000002" };

    const { attemptId } = await startAttempt(guest, quizId, "home");
    const questions = await query<{ id: string; correct: string; wrong: string }>(
      `SELECT q.id,
              (SELECT id FROM answer_options WHERE question_id = q.id AND is_correct) AS correct,
              (SELECT id FROM answer_options WHERE question_id = q.id AND NOT is_correct LIMIT 1) AS wrong
         FROM questions q WHERE quiz_id = $1 ORDER BY order_index`,
      [quizId],
    );
    const answers = Object.fromEntries(questions.map((q, i) => [q.id, i < 3 ? q.correct : q.wrong]));

    // Someone else can't submit or read this attempt.
    await expect(submitAttempt(attemptId, other, answers)).rejects.toThrow(/not found/);

    // Double-submit (refresh / network retry) at the same time → one scored result.
    const [r1, r2] = await Promise.all([submitAttempt(attemptId, guest, answers), submitAttempt(attemptId, guest, answers)]);
    expect([r1.score, r2.score]).toEqual([3, 3]);
    expect([r1.alreadySubmitted, r2.alreadySubmitted].sort()).toEqual([false, true]);
    expect((await queryOne<{ n: number }>("SELECT count(*)::int n FROM attempt_answers"))!.n).toBe(5);

    // A client claiming every answer is right can't inflate the score: keys live on the server.
    const result = await getAttemptResult(attemptId, guest);
    expect(result!.score).toBe(3);
    expect(result!.isOfficial).toBe(true);
    expect(await getAttemptResult(attemptId, other)).toBeNull();

    // A retake is allowed but counts as practice.
    const retake = await startAttempt(guest, quizId, "results");
    expect(retake.practice).toBe(true);
    const all = Object.fromEntries(questions.map((q) => [q.id, q.correct]));
    const r3 = await submitAttempt(retake.attemptId, guest, all);
    expect(r3).toMatchObject({ score: 5, isOfficial: false });
  });

  it("refuses attempts on quizzes that aren't published", async () => {
    const draft = await makeQuiz("draft");
    await expect(startAttempt({ userId: null, guestId: "00000000-0000-4000-8000-000000000003" }, draft, null)).rejects.toThrow(
      /not available/,
    );
  });

  // ---- automatic supply -------------------------------------------------------------------

  const enc = encodeURIComponent;
  function triviaFetcher(prompts: string[], calls: string[] = []) {
    return (async (url: string) => {
      calls.push(url);
      if (url.includes("api_token.php")) return new Response(JSON.stringify({ response_code: 0, token: "tok123" }));
      return new Response(
        JSON.stringify({
          response_code: 0,
          results: prompts.map((p, i) => ({
            type: "multiple",
            difficulty: "medium",
            category: enc("Geography"),
            question: enc(p),
            correct_answer: enc(`Right ${i}`),
            incorrect_answers: [enc(`Wrong ${i}a`), enc(`Wrong ${i}b`), enc(`Wrong ${i}c`)],
          })),
        }),
      );
    }) as unknown as typeof fetch;
  }
  const down = (async () => {
    throw new Error("network down");
  }) as unknown as typeof fetch;
  const TRIVIA = [
    "Which river flows through Baghdad?",
    "What is the tallest mountain in Africa?",
    "Which desert covers much of Mongolia?",
    "What is the capital city of Canada?",
    "Which ocean is the Mariana Trench in?",
    "Which country has the most islands?",
    "What is the largest lake in Africa?",
  ];

  it("fills the pool from Open Trivia DB without repeating questions", async () => {
    const calls: string[] = [];
    const first = await ensureQuizSupply({ fetcher: triviaFetcher(TRIVIA, calls) });
    expect(first).toMatchObject({ status: "created", source: "opentdb", reserve: 1 });
    const quiz = await queryOne<{ status: string; source: string; topic: string }>("SELECT status, source, topic FROM quizzes");
    expect(quiz).toMatchObject({ status: "approved", source: "opentdb", topic: "general" });
    const qs = await query<{ prompt: string; explanation: string; source_reference: string }>(
      "SELECT prompt, explanation, source_reference FROM questions ORDER BY order_index",
    );
    expect(qs.map((q) => q.prompt)).toEqual(TRIVIA.slice(0, 5));
    expect(qs[0].explanation).toBe("The correct answer is Right 0.");
    expect(qs[0].source_reference).toMatch(/Open Trivia Database.*CC BY-SA/);
    expect(calls.some((u) => u.includes("token=tok123"))).toBe(true);
    expect((await queryOne<{ value: string }>("SELECT value FROM app_settings WHERE key = 'opentdb.token'"))!.value).toBe("tok123");

    // The same questions come back: they're already used, so no quiz is made and the reserve stays at 1.
    const second = await ensureQuizSupply({ fetcher: triviaFetcher(TRIVIA) });
    expect(second).toMatchObject({ status: "waiting", reserve: 1 });
    expect((await queryOne<{ n: number }>("SELECT count(*)::int n FROM quizzes"))!.n).toBe(1);
  });

  it("uses Claude's review when available: drops flagged questions, keeps explanations and title", async () => {
    const result = await ensureQuizSupply({
      fetcher: triviaFetcher(TRIVIA),
      enrich: async (qs) => ({
        title: "Rivers, Peaks & Deserts",
        description: "Five questions about the planet's big features.",
        questions: qs.map((_, index) => ({ index, keep: index !== 1, explanation: `Because fact ${index}.` })),
      }),
    });
    expect(result).toMatchObject({ status: "created", source: "opentdb" });
    expect((await queryOne<{ title: string }>("SELECT title FROM quizzes"))!.title).toBe("Rivers, Peaks & Deserts");
    const qs = await query<{ prompt: string; explanation: string }>("SELECT prompt, explanation FROM questions ORDER BY order_index");
    expect(qs.map((q) => q.prompt)).not.toContain(TRIVIA[1]);
    expect(qs).toHaveLength(5);
    expect(qs[1].explanation).toBe("Because fact 2.");
  });

  it("never lets the pool run dry: built-in bank, then encores, when the API is down", async () => {
    // Pool has quizzes: an API failure just waits (and pauses the API for a while).
    await makeQuiz("approved", { source: "opentdb" });
    expect(await ensureQuizSupply({ fetcher: down })).toMatchObject({ status: "waiting", reserve: 1 });
    expect(await queryOne("SELECT value FROM app_settings WHERE key = 'opentdb.backoff_until'")).not.toBeNull();

    // Pool empty → a quiz from the built-in bank.
    await query("DELETE FROM quizzes");
    expect(await ensureQuizSupply({ fetcher: down })).toMatchObject({ status: "created", source: "bank" });

    // Bank used up and pool empty → an encore of the quiz shown longest ago (never the live one).
    const { SEED_QUIZZES } = await import("@/lib/sourcing/bank");
    await query("DELETE FROM quizzes");
    await tx(async (c) => {
      const { rows } = await c.query<{ id: string }>("INSERT INTO quizzes (title, status) VALUES ('used', 'retired') RETURNING id");
      for (const [i, [prompt]] of SEED_QUIZZES.flatMap((sq) => sq.questions).entries()) {
        await c.query("INSERT INTO questions (quiz_id, prompt, order_index) VALUES ($1, $2, $3)", [rows[0].id, prompt, i]);
      }
    });
    const old = await makeQuiz("approved", { title: "Oldie" });
    await runSchedulerTick(at("2026-12-01T10:00:30Z"));
    const live = await makeQuiz("approved", { title: "Live one" });
    await runSchedulerTick(at("2026-12-02T10:00:30Z"));
    const encore = await ensureQuizSupply({ fetcher: down });
    expect(encore).toMatchObject({ status: "created", source: "recycled" });
    const made = await queryOne<{ title: string; status: string }>("SELECT title, status FROM quizzes WHERE source = 'recycled'");
    expect(made).toEqual({ title: "Encore: Oldie", status: "approved" });
    expect((await queryOne<{ recycled_at: Date | null }>("SELECT recycled_at FROM quizzes WHERE id = $1", [old]))!.recycled_at).not.toBeNull();
    expect(live).toBeTruthy();
  });

  it("publishes admin-written quizzes ahead of automatic ones", async () => {
    await makeQuiz("approved", { title: "Auto", source: "opentdb" });
    const manual = await makeQuiz("approved", { title: "Mine" });
    expect(await runSchedulerTick(at("2026-12-03T10:00:30Z"))).toMatchObject({ status: "published", quizId: manual });
  });

  it("drops pending slots left on an old interval grid", async () => {
    const quizId = await makeQuiz("approved");
    await query("INSERT INTO release_slots (scheduled_at, quiz_id) VALUES ('2099-01-01T01:00:00Z', $1)", [quizId]);
    await query("UPDATE quizzes SET scheduled_at = '2099-01-01T01:00:00Z' WHERE id = $1", [quizId]);
    await runSchedulerTick(at("2026-12-03T10:00:30Z")); // 01:00 isn't on the 2-hour grid
    expect((await queryOne<{ n: number }>("SELECT count(*)::int n FROM release_slots WHERE scheduled_at > now()"))!.n).toBe(0);
  });

  // ---- catch-up ---------------------------------------------------------------------------

  it("saves missed quizzes and wrong answers until the player catches up", async () => {
    const { SLOT_MS } = await import("@/lib/config");
    const guest = { userId: null, guestId: "00000000-0000-4000-8000-0000000000aa" };
    const t0 = Date.now();
    const q1 = await makeQuiz("approved", { title: "One" });
    await runSchedulerTick(new Date(t0));

    // Play quiz 1, getting two answers wrong.
    const { attemptId } = await startAttempt(guest, q1, "home");
    const keys = await query<{ id: string; correct: string; wrong: string }>(
      `SELECT q.id, (SELECT id FROM answer_options WHERE question_id = q.id AND is_correct) AS correct,
              (SELECT id FROM answer_options WHERE question_id = q.id AND NOT is_correct LIMIT 1) AS wrong
         FROM questions q WHERE quiz_id = $1 ORDER BY order_index`,
      [q1],
    );
    await submitAttempt(attemptId, guest, Object.fromEntries(keys.map((k, i) => [k.id, i < 3 ? k.correct : k.wrong])));
    expect(await listWrongAnswers(guest)).toHaveLength(2);

    // Two more releases while the player is away; the newest is live, so only the middle one is "missed".
    const q2 = await makeQuiz("approved", { title: "Two" });
    await runSchedulerTick(new Date(t0 + SLOT_MS));
    await makeQuiz("approved", { title: "Three" });
    await runSchedulerTick(new Date(t0 + 2 * SLOT_MS));
    expect((await listMissedQuizzes(guest)).map((m) => m.title)).toEqual(["Two"]);
    expect(await listMissedQuizzes({ userId: null, guestId: "00000000-0000-4000-8000-0000000000bb" })).toEqual([]);

    // Catching up counts as the official attempt and clears the entry.
    const late = await startAttempt(guest, q2, "catchup");
    expect(late.practice).toBe(false);
    await submitAttempt(late.attemptId, guest, {});
    expect(await listMissedQuizzes(guest)).toEqual([]);

    // Replaying quiz 1 and answering correctly clears its wrong answers (quiz 2 was left blank, so those stay).
    expect((await listWrongAnswers(guest)).filter((w) => w.quizId === q1)).toHaveLength(2);
    const retry = await startAttempt(guest, q1, "review");
    await submitAttempt(retry.attemptId, guest, Object.fromEntries(keys.map((k) => [k.id, k.correct])));
    const left = await listWrongAnswers(guest);
    expect(left.filter((w) => w.quizId === q1)).toEqual([]);
    expect(left.every((w) => w.quizId === q2)).toBe(true);
  });
});
