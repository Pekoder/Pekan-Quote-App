# World Knowledge Quiz

A general-knowledge quiz that publishes a new set of questions every 5 hours (configurable), writes its own quizzes from an open trivia API, notifies opted-in players with Web Push, saves every quiz a player misses so they can catch up, and tracks history and streaks. Built to the *World Knowledge Quiz PRD v1.0* (MVP scope).

**Stack:** Next.js 16 (App Router, TypeScript), PostgreSQL (`pg`), Tailwind CSS 4, Web Push (VAPID) and an installable PWA.

## Quick start

```bash
cp .env.example .env.local        # set DATABASE_URL, CRON_SECRET
npm install
npm run vapid                     # paste the keys into .env.local
npm run db:seed                   # migrate + admin account + 10 starter quizzes
npm run dev                       # http://localhost:3000
```

Seeding creates the admin account `admin@example.com` with the password `change-me-now` (or whatever `SEED_ADMIN_*` says) and **publishes the first quiz**. It also adds nine approved quizzes to the auto-release pool (18 hours of content) and one draft that fails validation, so you can see the publishing gate at work.

| Script | Purpose |
| --- | --- |
| `npm run db:migrate` | Apply SQL migrations in `db/migrations` |
| `npm run db:seed` | Migrate, then seed (safe to re-run) |
| `npm run jobs` / `npm run jobs -- --loop` | Run the publisher and push queue once, or as a worker |
| `npm test` | Unit tests. Add `TEST_DATABASE_URL=…` to run the integration tests too (they **wipe** that database) |
| `npm run lint` / `npm run typecheck` | Static checks |

## Product decisions (PRD §19 defaults)

| Decision | Implemented as |
| --- | --- |
| Questions per quiz | 5 by default. Validation allows 5–10 (`QUIZ_MIN/MAX_QUESTIONS`) |
| Release slots | Every `RELEASE_INTERVAL_HOURS` (default **5**), aligned to UTC. With 5 hours the clock times shift each day (00:00, 05:00, 10:00, 15:00, 20:00, 01:00 …); 1, 2, 3, 4, 6, 8 or 12 give fixed daily times |
| Missed quizzes | Nothing expires. **Catch up** (`/catch-up`) lists every quiz released since the player started that they haven't answered, plus questions they got wrong. A first go at a missed quiz still counts as official |
| Guest play | Yes. A guest cookie tracks attempts, and signing up or in merges them into the account |
| Retakes | Allowed. Only the **first completed attempt** is official (streaks and stats); later ones are practice |
| Answer reveal | After final submission, with explanations. Source references stay internal (admins only) |
| Quiz not ready | Can't happen with auto-supply on (see below). With it off, the previous quiz stays current and the slot is retried until it ends |
| Availability | Every published quiz stays playable in `/quizzes`. The newest one is "current" |
| Streak rule | A day counts when you complete at least one official quiz that day, in your timezone. The streak is the run of consecutive days ending today, or ending yesterday if you haven't played yet today |

## How publishing works

`runSchedulerTick()` (`src/lib/publisher.ts`) is idempotent, and any number of processes can run it at the same time:

1. It makes sure a `release_slots` row exists for the current slot (`scheduled_at` is unique).
2. Earlier slots that never published are marked `missed`. They are **not** back-filled, so a long outage can't trigger a burst of stale alerts.
3. It claims the current slot with `FOR UPDATE SKIP LOCKED`. If the slot is pending, it publishes the assigned quiz, or else the oldest approved quiz in the pool. The quiz is re-validated first.
4. In the same transaction it queues one `notification_log` row per eligible subscription. `unique(quiz_id, subscription_id)` means a re-run can never notify twice.

Push fan-out (`processNotificationQueue()` in `src/lib/push.ts`) runs separately from publication:
- Rows are claimed with `SKIP LOCKED`.
- 429, 5xx and network errors are retried with backoff (3 attempts).
- 404 and 410 deactivate the subscription.
- Every outcome is logged and shown in **Admin → Delivery logs**.
- Duplicate alerts are also collapsed by the push `topic` and the notification `tag`.

**Triggering the scheduler (pick one):**
- **Single server:** `ENABLE_INTERNAL_SCHEDULER=true` ticks every 30 seconds inside the Next.js process (`src/instrumentation.ts`).
- **External cron / serverless:** call `GET /api/cron/tick` with `Authorization: Bearer $CRON_SECRET` every minute. Keep this running: it publishes, sends pushes and sources new quizzes.
- **Worker process:** `npm run jobs -- --loop`.

Running more than one is safe. `GET /api/health` returns 503 if the current slot hasn't published within 5 minutes, which makes it a good target for uptime alerts.

## Automatic questions

With `AUTO_SOURCING` on (the default), every scheduler run tops up a reserve of `AUTO_POOL_TARGET` (default 3) approved quizzes, one new quiz per run (`src/lib/sourcing/supply.ts`):

1. **Open Trivia DB** (`opentdb.com`, free, no key, CC BY-SA 4.0). Each quiz takes one category in rotation (general, geography, history, science, computers, animals, sports, art, mythology). A session token stored in `app_settings` stops repeats, and any question already in the database is skipped. If the API fails, it is paused for 10 minutes.
2. **Optional Claude review.** Set `ANTHROPIC_API_KEY` and each new quiz gets a title, a description and a short explanation per question, written by Claude (`claude-opus-5-5`, low effort). Claude also drops questions whose answer looks wrong, outdated or ambiguous. Server-side refusal fallback is on. Without a key, explanations read "The correct answer is …".
3. **Fallbacks when the reserve is empty:**
   - First, unused questions from the built-in bank (`src/lib/sourcing/bank.ts`).
   - Then an **encore** of the quiz shown longest ago, never the live one.

   This way a slot never goes empty, even if the API is down.

Quizzes written by an admin always publish before automatic ones. The admin list shows each quiz's source. The schema additions (`quizzes.source`, `app_settings`) apply themselves on the first scheduler run, so existing deployments need no manual migration.

## Admin workflow

Admins work at `/admin`. The flow is **Draft → In review → Approved → Published → Retired (unpublished)**:
- Only drafts can be edited.
- Submitting for review and approving both require every question to have a prompt, 2–6 distinct options, exactly one correct answer, an explanation and a source.
- The editor flags near-duplicate questions from the last 30 days.
- Approved quizzes can be pinned to a specific slot, left in the pool, or **published now**. Publishing now fills the current slot, so the scheduler won't publish a second quiz.
- Published quizzes are locked so scores stay consistent.

To grant admin rights, list emails in `ADMIN_EMAILS`, or set `users.is_admin = true` directly.

## Design

The palette is `#050F2A` (main colour, near-black navy), `#FF5555` (coral accent), `#F2FDFF` (page background) and `#B0CDF1` (sky blue). These are defined as theme tokens in `src/app/globals.css`.

Fonts:
- **Body:** Manrope, self-hosted via `@fontsource-variable/manrope`.
- **Titles:** **Olline**. This is a commercial font (Rasio Studio, sold on MyFonts), so it isn't in the repo. Once you've bought a web licence, save the file as `public/fonts/olline.woff2` and titles will switch to it automatically. Until then, titles use the free geometric font Outfit, and browsers will log a harmless 404 for the missing file.

On phones there's a bottom tab bar, and the quiz's Back/Next buttons stay fixed at the bottom of the screen.

## Layout

```
db/migrations/        SQL schema (users, sessions, quizzes, questions, answer_options, release_slots,
                      quiz_attempts, attempt_answers, push_subscriptions, notification_log, analytics_events)
scripts/              migrate, seed (+ question bank), vapid, run-jobs
src/lib/              server logic: publisher, push queue, attempts/scoring, auth, validation, streaks
src/app/              pages (home, quiz, results, history, archive, settings, privacy, admin) + API routes
public/sw.js          service worker: push display, click → deep link, offline page
tests/                unit tests + Postgres integration tests (idempotency, concurrency, scoring, push retries)
```

## Security and privacy notes

- **Passwords:** scrypt hashes. Sessions are random tokens stored as SHA-256 hashes, in httpOnly SameSite=Lax cookies.
- **Authorization:** admin pages and actions check rights on the server.
- **Request protection:** JSON endpoints check `Origin`. Sign-in, sign-up, submission, push and event endpoints are rate-limited (in memory, so use a shared store with multiple instances).
- **Scoring:** happens only on the server. Answer keys and explanations are never sent before submission.
- **Analytics:** events from a whitelist, with no user IDs or answer-level data.
- **Account deletion:** cascades to attempts and subscriptions.

## Not in this MVP

- Email notifications.
- Leaderboards and badges.
- Topic filters.
- Multilingual content.
- Production monitoring and backups. Point your log platform at the JSON-lines stdout and your uptime checker at `/api/health`.

**iOS/iPadOS:** Web Push only works after "Add to Home Screen". The app detects this and explains it to the user.
