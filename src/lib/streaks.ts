/**
 * Streak rule (FR-10), shown to users on the History page:
 *
 *   A day counts when you complete at least one quiz for the first time
 *   (your official attempt — practice retakes don't count). Days are
 *   calendar days in your own timezone. Your current streak is the number
 *   of consecutive counted days ending today, or ending yesterday if you
 *   haven't played yet today.
 */
export const STREAK_RULE =
  "A day counts when you complete at least one quiz for the first time (practice retakes don't count). Days follow your local timezone. Your streak is the run of consecutive counted days ending today — or yesterday, if you haven't played yet today.";

/** YYYY-MM-DD for `d` in `timeZone`. Falls back to UTC for unknown zones. */
export function localDay(d: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function dayNumber(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

export interface StreakSummary {
  current: number;
  longest: number;
  playedToday: boolean;
  daysPlayed: number;
}

export function computeStreak(completions: Date[], timeZone: string, now: Date = new Date()): StreakSummary {
  const days = Array.from(new Set(completions.map((d) => dayNumber(localDay(d, timeZone))))).sort((a, b) => a - b);
  const today = dayNumber(localDay(now, timeZone));

  let longest = 0;
  let run = 0;
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && days[i] === days[i - 1] + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }

  const played = new Set(days);
  const playedToday = played.has(today);
  let current = 0;
  let cursor = playedToday ? today : today - 1;
  while (played.has(cursor)) {
    current++;
    cursor--;
  }
  return { current, longest, playedToday, daysPlayed: days.length };
}
