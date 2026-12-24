import type { ReminderView } from "@lionmouth/shared";

import { byWhen, lengthInWords } from "../data/time.ts";

const MINUTE = 60;

/** What a notification says. The time is that of the device it shows on. */
export function wordsOf(
  { moment, name, label, at }: ReminderView,
  now: number,
): { title: string; body: string } {
  const body = {
    asked: `${/[.?!…]$/.test(label) ? label : `${label}.`} Answer before ${byWhen(at, now)}.`,
    soon: `${label} opens in ${minutesTo(at, now)}. Your answer is missing.`,
    waiting: `${label} is waiting. You can stop it until ${byWhen(at, now)}.`,
  }[moment];
  return { title: name, body };
}

/** The message was a few seconds on its way, so an hour is never quite one. */
const minutesTo = (at: number, now: number) =>
  lengthInWords(Math.max(1, Math.round((at - now) / MINUTE)) * MINUTE);
