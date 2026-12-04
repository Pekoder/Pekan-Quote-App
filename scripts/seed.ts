/*
 * Seed the database with an admin account and the starter question bank.
 *   npm run db:seed
 * The first quiz is published into the current slot; the rest are approved and
 * form the pool the scheduler draws from. After that, questions are sourced automatically
 * (see src/lib/sourcing). Safe to re-run.
 */
import { closePool, queryOne, tx } from "../src/lib/db";
import { hashPassword } from "../src/lib/password";
import { publishQuizTx } from "../src/lib/publisher";
import { writeQuizContent } from "../src/lib/quizzes";
import { slotStart } from "../src/lib/schedule";
import { SEED_QUIZZES } from "../src/lib/sourcing/bank";
import { migrate } from "./migrate";

async function main() {
  await migrate();

  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@example.com").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? "change-me-now";
  const existingAdmin = await queryOne("SELECT id FROM users WHERE lower(email) = $1", [email]);
  let adminId: string;
  if (existingAdmin) {
    adminId = existingAdmin.id;
  } else {
    const row = await queryOne<{ id: string }>(
      "INSERT INTO users (display_name, email, password_hash, is_admin) VALUES ($1, $2, $3, true) RETURNING id",
      ["Quiz Admin", email, await hashPassword(password)],
    );
    adminId = row!.id;
    console.log(`created admin ${email} / ${password}${process.env.SEED_ADMIN_PASSWORD ? "" : "  (default — change it!)"}`);
  }

  const count = await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM quizzes");
  if (count!.n > 0) {
    console.log("quizzes already present — skipping question bank");
    return;
  }

  for (const [i, sq] of SEED_QUIZZES.entries()) {
    await tx(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO quizzes (title, status, approved_at, created_by, reviewed_by, source)
         VALUES ($1, 'approved', now() + make_interval(secs => $2), $3, $3, 'bank') RETURNING id`,
        [sq.title, i, adminId],
      );
      const quizId = rows[0].id;
      await writeQuizContent(c, quizId, {
        title: sq.title,
        description: sq.description,
        topic: sq.topic,
        difficulty: "mixed",
        questions: sq.questions.map(([prompt, options, correct, explanation, source, difficulty]) => ({
          prompt,
          explanation,
          sourceReference: source,
          topic: sq.topic,
          difficulty,
          options: options.map((label, oi) => ({ label, isCorrect: oi === correct })),
        })),
      });
      if (i === 0) {
        const now = new Date();
        await publishQuizTx(c, quizId, now);
        await c.query(
          `INSERT INTO release_slots (scheduled_at, quiz_id, status, published_at) VALUES ($1, $2, 'published', $3)
           ON CONFLICT (scheduled_at) DO UPDATE SET quiz_id = EXCLUDED.quiz_id, status = 'published', published_at = EXCLUDED.published_at`,
          [slotStart(now), quizId, now],
        );
      }
    });
  }

  // A draft that fails validation, to demonstrate the publishing gate in the admin.
  await tx(async (c) => {
    const { rows } = await c.query<{ id: string }>(
      "INSERT INTO quizzes (title, status, created_by) VALUES ('Space Exploration (draft)', 'draft', $1) RETURNING id",
      [adminId],
    );
    await writeQuizContent(c, rows[0].id, {
      title: "Space Exploration (draft)",
      description: "Rockets, probes and the people who flew them.",
      topic: "science",
      difficulty: "mixed",
      questions: [
        {
          prompt: "Who was the first human to travel into space?",
          explanation: "Soviet cosmonaut Yuri Gagarin orbited Earth aboard Vostok 1 on 12 April 1961.",
          sourceReference: "ESA — Yuri Gagarin, first human in space",
          difficulty: "easy",
          options: [
            { label: "Yuri Gagarin", isCorrect: true },
            { label: "Neil Armstrong", isCorrect: false },
            { label: "Alan Shepard", isCorrect: false },
            { label: "John Glenn", isCorrect: false },
          ],
        },
        {
          prompt: "Which spacecraft is the most distant human-made object from Earth?",
          explanation: "",
          sourceReference: "",
          difficulty: "medium",
          options: [
            { label: "Voyager 1", isCorrect: false },
            { label: "Pioneer 10", isCorrect: false },
            { label: "New Horizons", isCorrect: false },
          ],
        },
      ],
    });
  });

  console.log(`seeded ${SEED_QUIZZES.length} quizzes (1 published, ${SEED_QUIZZES.length - 1} approved in the pool) + 1 draft`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(closePool);
