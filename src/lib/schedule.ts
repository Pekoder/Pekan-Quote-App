import { SLOT_MS } from "./config";

/** Start of the release slot containing `at` (SLOT_HOURS long, aligned to the Unix epoch in UTC). */
export function slotStart(at: Date | number = Date.now()): Date {
  const t = typeof at === "number" ? at : at.getTime();
  return new Date(Math.floor(t / SLOT_MS) * SLOT_MS);
}

/** Start of the next slot strictly after `at`. */
export function nextSlot(at: Date | number = Date.now()): Date {
  return new Date(slotStart(at).getTime() + SLOT_MS);
}

export function isSlotBoundary(at: Date): boolean {
  return at.getTime() % SLOT_MS === 0;
}

/** The next `count` slots starting with the one after `from`. */
export function upcomingSlots(count: number, from: Date | number = Date.now()): Date[] {
  const first = nextSlot(from).getTime();
  return Array.from({ length: count }, (_, i) => new Date(first + i * SLOT_MS));
}
