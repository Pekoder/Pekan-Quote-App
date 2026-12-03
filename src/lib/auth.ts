import { createHash, randomBytes, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { query, queryOne, tx } from "./db";

const SESSION_COOKIE = "wkq_session";
const GUEST_COOKIE = "wkq_guest";
const SESSION_DAYS = 30;

export interface CurrentUser {
  id: string;
  displayName: string;
  email: string;
  isAdmin: boolean;
  timezone: string;
  quizAlerts: boolean;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const cookieBase = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

/** Must be called from a Server Action or Route Handler (cookies are writable there). */
export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await query("INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)", [sha256(token), userId, expires]);
  (await cookies()).set(SESSION_COOKIE, token, { ...cookieBase, expires });
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await query("DELETE FROM sessions WHERE id = $1", [sha256(token)]);
  store.delete(SESSION_COOKIE);
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = await queryOne<{
    id: string;
    display_name: string;
    email: string;
    is_admin: boolean;
    timezone: string;
    quiz_alerts: boolean;
  }>(
    `SELECT u.id, u.display_name, u.email, u.is_admin, u.timezone, u.quiz_alerts
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.expires_at > now()`,
    [sha256(token)],
  );
  if (!row) return null;
  return {
    id: row.id,
    displayName: row.display_name,
    email: row.email,
    isAdmin: row.is_admin,
    timezone: row.timezone,
    quizAlerts: row.quiz_alerts,
  };
});

export async function requireUser(next = "/"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(next)}`);
  return user;
}

/** Server-side authorization for every admin page and action. */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser("/admin");
  if (!user.isAdmin) redirect("/");
  return user;
}

/** Read the guest id cookie (may be absent). */
export async function getGuestId(): Promise<string | null> {
  const v = (await cookies()).get(GUEST_COOKIE)?.value;
  return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
}

/** Read or create the guest id. Only callable where cookies are writable. */
export async function ensureGuestId(): Promise<string> {
  const existing = await getGuestId();
  if (existing) return existing;
  const id = randomUUID();
  (await cookies()).set(GUEST_COOKIE, id, { ...cookieBase, maxAge: 365 * 86_400 });
  return id;
}

export interface Player {
  userId: string | null;
  guestId: string | null;
}

/** Who is playing: the signed-in user, otherwise the guest on this device. */
export async function getPlayer(): Promise<Player> {
  const user = await getCurrentUser();
  return { userId: user?.id ?? null, guestId: await getGuestId() };
}

/**
 * After sign-in/up, move this device's guest attempts and push subscription onto the account.
 * If the account already has an official attempt for a quiz, the guest's one becomes practice.
 */
export async function mergeGuestIntoUser(userId: string) {
  const guestId = await getGuestId();
  if (!guestId) return;
  await tx(async (c) => {
    await c.query(
      `UPDATE quiz_attempts g SET is_official = false
        WHERE g.guest_id = $1 AND g.user_id IS NULL AND g.is_official
          AND EXISTS (SELECT 1 FROM quiz_attempts u WHERE u.user_id = $2 AND u.quiz_id = g.quiz_id AND u.is_official)`,
      [guestId, userId],
    );
    await c.query("UPDATE quiz_attempts SET user_id = $2 WHERE guest_id = $1 AND user_id IS NULL", [guestId, userId]);
    await c.query("UPDATE push_subscriptions SET user_id = $2 WHERE guest_id = $1 AND user_id IS NULL", [guestId, userId]);
  });
}

export function isAdminEmail(email: string): boolean {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
}
