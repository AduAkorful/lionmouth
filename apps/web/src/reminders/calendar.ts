import type { QuestionView, VaultView } from "@lionmouth/shared";

const HOUR = 3_600;
/** A calendar needs an end. */
const LENGTH = 600;
/** The longest line a calendar has to read, in bytes. */
const LINE = 75;

interface Entry {
  question: Pick<QuestionView, "id" | "label" | "opensAt">;
  vault: Pick<VaultView, "id" | "name">;
  link: string;
  /** Whether the person it is for has answered. */
  answered: boolean;
}

/**
 * The moment the answers open, as a file that every calendar takes (RFC 5545). Whoever hasn't answered
 * hears from it an hour before.
 */
export function calendarFile({ question, vault, link, answered }: Entry, now: number): string {
  const { id, label, opensAt } = question;
  const early = opensAt - now > 2 * HOUR ? "1H" : "10M";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lionmouth//Requests//EN",
    "BEGIN:VEVENT",
    `UID:${vault.id}-${id}@lionmouth`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(opensAt)}`,
    `DTEND:${stamp(opensAt + LENGTH)}`,
    `SUMMARY:${escaped(`${label} opens, ${vault.name}`)}`,
    `DESCRIPTION:${escaped(`${answered ? "See what comes out" : "Answer before this"}: ${link}`)}`,
    `URL:${link}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escaped(label)}`,
    `TRIGGER:${answered ? "PT0M" : `-PT${early}`}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map((line) => `${folded(line)}\r\n`).join("");
}

/** "Invoice-1042.ics", in whatever script the label is. */
export const calendarName = (label: string) =>
  `${label.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "request"}.ics`;

/** In world time, so that it is right wherever the calendar is. */
const stamp = (at: number) =>
  new Date(at * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");

const escaped = (text: string) =>
  text.replace(/[\\;,]/g, (sign) => `\\${sign}`).replace(/\r?\n/g, "\\n");

/** A longer line goes on in the next one, after a space. No letter may be cut in two. */
function folded(line: string): string {
  const lines = [""];
  let used = 0;
  for (const letter of line) {
    const bytes = new TextEncoder().encode(letter).length;
    if (used + bytes > LINE) {
      lines.push("");
      used = 1;
    }
    lines[lines.length - 1] += letter;
    used += bytes;
  }
  return lines.join("\r\n ");
}
