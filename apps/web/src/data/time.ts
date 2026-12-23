/** Times as people say them. Everything is in seconds since 1970, like the vault itself. */

/** How far ahead this device's clock is, in seconds. Many are wrong by a minute or more. */
let ahead = 0;
/** A reply takes a moment to arrive, so a smaller difference than this says nothing. */
const SLACK = 3;

/** Sets the clock by what the time really was `age` seconds ago. */
export function learnTime(real: number, age = 0): void {
  const difference = Math.floor(Date.now() / 1000 - age) - real;
  ahead = Number.isFinite(difference) && Math.abs(difference) > SLACK ? difference : 0;
}

export const now = () => Math.floor(Date.now() / 1000) - ahead;

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const short = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" });

/** Kept on one line, because "PM" alone on the next one looks lost. */
export const timeOf = (at: number) => clock.format(at * 1000).replace(/\s/g, "\u00a0");
export const dateOf = (at: number) => short.format(at * 1000);

/** "today at 12:00", "tomorrow at 09:00", "on Friday at 12:00" or "on 4 Jan at 12:00". */
export const whenOf = (at: number, from: number = now()): string =>
  `${dayOf(at, from)} at ${timeOf(at)}`;

/** The end of "before …": just the clock for today, and the day with it for any other. */
export const byWhen = (at: number, from: number = now()): string =>
  daysBetween(from, at) === 0 ? timeOf(at) : whenOf(at, from).replace(/^on /, "");

/** The same without the clock: "today", "on Friday". */
export function dayOf(at: number, from: number = now()): string {
  const days = daysBetween(from, at);
  return days === 0
    ? "today"
    : days === 1
      ? "tomorrow"
      : days === -1
        ? "yesterday"
        : days > 1 && days < 7
          ? `on ${weekday.format(at * 1000)}`
          : `on ${dateOf(at)}`;
}

/** Calendar days, so 23:59 to 00:01 is one day and not none. */
function daysBetween(from: number, to: number): number {
  const midnight = (at: number) => new Date(at * 1000).setHours(0, 0, 0, 0);
  // Rounded, because a day with a clock change isn't 24 hours long.
  return Math.round((midnight(to) - midnight(from)) / 86_400_000);
}

/** "2:13:47", or "1 day, 2:13:47". */
export function countdown(seconds: number): { days: number; clock: string } {
  const left = Math.max(0, seconds);
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(left / 3600) % 24;
  return {
    days: Math.floor(left / 86_400),
    clock: `${hours}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`,
  };
}

/** "1 minute", "2 hours", "3 days", for a list of choices. */
export function lengthOf(seconds: number): string {
  const units = [
    [86_400, "day"],
    [3_600, "hour"],
    [60, "minute"],
    [1, "second"],
  ] as const;
  const parts: string[] = [];
  let left = seconds;
  for (const [size, name] of units) {
    const count = Math.floor(left / size);
    if (count > 0) parts.push(`${count} ${name}${count === 1 ? "" : "s"}`);
    left -= count * size;
  }
  return parts.join(" and ") || "no time";
}

/** The same in the middle of a sentence: "a minute", "an hour", "3 days". */
export const lengthInWords = (seconds: number): string =>
  lengthOf(seconds).replace(/^1 (?=\w+$)/, () => (seconds === 3_600 ? "an " : "a "));
