"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSession, destroySession, getCurrentUser, isAdminEmail, mergeGuestIntoUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export interface FormState {
  error?: string;
  ok?: string;
}

function safeNext(next: FormDataEntryValue | null): string {
  const s = typeof next === "string" ? next : "/";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/";
}

function validTimezone(tz: unknown): string {
  if (typeof tz !== "string") return "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

async function throttled(bucket: string): Promise<boolean> {
  return !rateLimit(`${bucket}:${clientIp(await headers())}`, 10, 10 * 60_000).ok;
}

const SignUp = z.object({
  displayName: z.string().trim().min(1, "Please enter a display name.").max(40, "Display name is too long."),
  email: z.string().trim().toLowerCase().email("Please enter a valid email address.").max(200),
  password: z.string().min(8, "Password must be at least 8 characters.").max(200),
});

export async function signUp(_prev: FormState, form: FormData): Promise<FormState> {
  if (await throttled("signup")) return { error: "Too many attempts. Please wait a few minutes." };
  const parsed = SignUp.safeParse({
    displayName: form.get("displayName"),
    email: form.get("email"),
    password: form.get("password"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { displayName, email, password } = parsed.data;
  if (await queryOne("SELECT 1 FROM users WHERE lower(email) = $1", [email])) {
    return { error: "An account with that email already exists. Try signing in." };
  }
  const user = await queryOne<{ id: string }>(
    `INSERT INTO users (display_name, email, password_hash, is_admin, timezone) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [displayName, email, await hashPassword(password), isAdminEmail(email), validTimezone(form.get("timezone"))],
  );
  await mergeGuestIntoUser(user!.id);
  await createSession(user!.id);
  redirect(safeNext(form.get("next")));
}

export async function signIn(_prev: FormState, form: FormData): Promise<FormState> {
  if (await throttled("signin")) return { error: "Too many attempts. Please wait a few minutes." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const user = await queryOne<{ id: string; password_hash: string }>("SELECT id, password_hash FROM users WHERE lower(email) = $1", [email]);
  // Same message either way, so the form doesn't reveal which emails are registered.
  if (!user || !(await verifyPassword(password, user.password_hash))) return { error: "Incorrect email or password." };
  const tz = form.get("timezone");
  if (tz) await query("UPDATE users SET timezone = $2 WHERE id = $1", [user.id, validTimezone(tz)]);
  await mergeGuestIntoUser(user.id);
  await createSession(user.id);
  redirect(safeNext(form.get("next")));
}

export async function signOut() {
  await destroySession();
  redirect("/");
}

const Profile = z.object({
  displayName: z.string().trim().min(1, "Please enter a display name.").max(40),
  timezone: z.string(),
});

export async function updateProfile(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please sign in again." };
  const parsed = Profile.safeParse({ displayName: form.get("displayName"), timezone: form.get("timezone") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await query("UPDATE users SET display_name = $2, timezone = $3 WHERE id = $1", [
    user.id,
    parsed.data.displayName,
    validTimezone(parsed.data.timezone),
  ]);
  return { ok: "Profile saved." };
}

export async function setQuizAlerts(enabled: boolean) {
  const user = await getCurrentUser();
  if (!user) return;
  await query("UPDATE users SET quiz_alerts = $2 WHERE id = $1", [user.id, enabled]);
}

export async function deleteAccount(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please sign in again." };
  if (String(form.get("confirm") ?? "").trim().toLowerCase() !== "delete") return { error: 'Type "delete" to confirm.' };
  // Cascades to sessions, attempts and push subscriptions.
  await query("DELETE FROM users WHERE id = $1", [user.id]);
  await destroySession();
  redirect("/?deleted=1");
}
