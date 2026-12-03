-- World Knowledge Quiz — initial schema.
-- All timestamps are stored as timestamptz (UTC). Display conversion happens in the browser.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name  text NOT NULL,
  email         text NOT NULL,
  password_hash text NOT NULL,
  is_admin      boolean NOT NULL DEFAULT false,
  timezone      text NOT NULL DEFAULT 'UTC',
  quiz_alerts   boolean NOT NULL DEFAULT true, -- account-wide "pause all alerts" switch
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE sessions (
  id          text PRIMARY KEY,               -- sha256 of the session token; the raw token only lives in the cookie
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE quizzes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL,
  description   text NOT NULL DEFAULT '',
  topic         text NOT NULL DEFAULT 'general',
  difficulty    text NOT NULL DEFAULT 'mixed' CHECK (difficulty IN ('easy','medium','hard','mixed')),
  status        text NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','in_review','approved','published','retired')),
  scheduled_at  timestamptz,                  -- mirrors the release slot it is assigned to, if any
  published_at  timestamptz,
  approved_at   timestamptz,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quizzes_status_idx ON quizzes (status, published_at DESC);

CREATE TABLE questions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id          uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  prompt           text NOT NULL,
  explanation      text NOT NULL DEFAULT '',
  source_reference text NOT NULL DEFAULT '',  -- internal only, never sent to players
  topic            text NOT NULL DEFAULT 'general',
  difficulty       text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
  order_index      int  NOT NULL,
  UNIQUE (quiz_id, order_index) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE answer_options (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label       text NOT NULL,
  is_correct  boolean NOT NULL DEFAULT false,
  order_index int  NOT NULL,
  UNIQUE (question_id, order_index) DEFERRABLE INITIALLY DEFERRED
);

-- One row per two-hour slot. The unique scheduled_at makes slot claiming idempotent:
-- however many times the scheduler runs, a slot is published at most once.
CREATE TABLE release_slots (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scheduled_at  timestamptz NOT NULL UNIQUE,
  quiz_id       uuid UNIQUE REFERENCES quizzes(id) ON DELETE SET NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','missed')),
  published_at  timestamptz,
  retry_count   int  NOT NULL DEFAULT 0,
  last_error    text,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE quiz_attempts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid REFERENCES users(id) ON DELETE CASCADE,
  guest_id      uuid,
  quiz_id       uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  started_at    timestamptz NOT NULL DEFAULT now(),
  submitted_at  timestamptz,
  score         int,
  total         int,
  status        text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','submitted')),
  is_official   boolean NOT NULL DEFAULT false,  -- first completed attempt; counts for streaks
  source        text,                              -- 'push', 'home', 'archive', ...
  CHECK (user_id IS NOT NULL OR guest_id IS NOT NULL)
);
CREATE INDEX quiz_attempts_user_idx  ON quiz_attempts (user_id, submitted_at DESC);
CREATE INDEX quiz_attempts_guest_idx ON quiz_attempts (guest_id, submitted_at DESC);
-- At most one official (counted) attempt per player per quiz.
CREATE UNIQUE INDEX quiz_attempts_official_user  ON quiz_attempts (user_id, quiz_id)  WHERE is_official AND user_id IS NOT NULL;
CREATE UNIQUE INDEX quiz_attempts_official_guest ON quiz_attempts (guest_id, quiz_id) WHERE is_official AND user_id IS NULL;

CREATE TABLE attempt_answers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id         uuid NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
  question_id        uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected_option_id uuid REFERENCES answer_options(id) ON DELETE SET NULL,
  is_correct         boolean NOT NULL,
  UNIQUE (attempt_id, question_id)
);

CREATE TABLE push_subscriptions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid REFERENCES users(id) ON DELETE CASCADE,
  guest_id        uuid,
  endpoint        text NOT NULL UNIQUE,
  p256dh          text NOT NULL,
  auth            text NOT NULL,
  user_agent      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  active          boolean NOT NULL DEFAULT true
);

-- Doubles as the notification job queue. unique(quiz_id, subscription_id) makes enqueueing
-- idempotent so a re-run publish never sends the same alert twice.
CREATE TABLE notification_log (
  id               bigserial PRIMARY KEY,
  quiz_id          uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  subscription_id  uuid REFERENCES push_subscriptions(id) ON DELETE SET NULL,
  user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  channel          text NOT NULL DEFAULT 'web_push',
  status           text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','sending','sent','retry','failed','expired')),
  attempts         int  NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  sent_at          timestamptz,
  error_code       text,
  UNIQUE (quiz_id, subscription_id)
);
CREATE INDEX notification_log_queue_idx ON notification_log (status, next_attempt_at);

CREATE TABLE analytics_events (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL,
  props       jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analytics_events_name_idx ON analytics_events (name, created_at);
