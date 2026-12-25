import { actionKey, type ActionView, type QuestionView, type VaultView } from "@lionmouth/shared";

import type { Person } from "../data/people.ts";

/** Where one signer stands on one request. */
export type Standing =
  | "signed"
  | "differs"
  /** They signed, but their answer couldn't be unlocked, so nobody knows what it says. */
  | "unopened"
  | "absent";

export interface Tally {
  /** Everyone who signed the answer that won, or nobody if none did. */
  agreed: Person[];
  differed: Person[];
  unopened: Person[];
  /** Everyone who didn't sign. */
  missing: Person[];
  action: ActionView | null;
}

export const answerOf = (question: QuestionView, person: Person): ActionView | null =>
  question.answers.find(({ signer }) => signer === person.wallet)?.action ?? null;

export const isSame = (a: ActionView, b: ActionView) => actionKey(a) === actionKey(b);

/** Sorts the signers by what they answered. The vault did the counting: this only reads it out. */
export function tallyOf(question: QuestionView, people: readonly Person[]): Tally {
  const { action } = question;
  const tally: Tally = { agreed: [], differed: [], unopened: [], missing: [], action };
  for (const person of people) {
    const answer = answerOf(question, person);
    if (!answer) (hasSealed(question, person) ? tally.unopened : tally.missing).push(person);
    else if (action && isSame(answer, action)) tally.agreed.push(person);
    else tally.differed.push(person);
  }
  return tally;
}

export const hasSealed = ({ sealedBy }: QuestionView, { wallet }: Person): boolean =>
  wallet !== null && sealedBy.includes(wallet);

/** How a request can end before its answers are ever shown. */
const EARLY: readonly QuestionView["status"][] = ["asked", "expired", "stopped", "called-off"];

export const wasOpened = ({ status, answers }: QuestionView): boolean =>
  answers.length > 0 || !EARLY.includes(status);

export function standingOf(question: QuestionView, person: Person): Standing {
  const sealed = hasSealed(question, person);
  if (!wasOpened(question)) return sealed ? "signed" : "absent";
  const answer = answerOf(question, person);
  if (!answer) return sealed ? "unopened" : "absent";
  // Without a winner, an answer only stands out if someone wrote another one.
  const others = question.answers.map(({ action }) => action);
  const agrees = (question.action ? [question.action] : others).every((other) =>
    isSame(answer, other),
  );
  return agrees ? "signed" : "differs";
}

/** The vault stops taking answers this long before they open. */
export const SEALING_GAP = 30;

/** The answers get this long to open. After that, any signer can give up on them. */
const HEAD_START = 600;

/** Opening takes a few seconds. After this long, an unopened request needs an explanation. */
const LATE = 45;

export const isLate = ({ status, opensAt }: QuestionView, now: number): boolean =>
  status === "asked" && now >= opensAt + LATE;

/** Whether something keeps the answers from opening, so that a signer has to step in. */
export const isStuck = ({ status, opensAt }: QuestionView, now: number): boolean =>
  status === "asked" && now >= opensAt + HEAD_START;

/** What a signer can do about a request right now. */
export type Stage =
  /** Still taking answers. */
  | "sealing"
  /** Its time has come, and the answers are about to be opened. */
  | "opening"
  /** The result is in. */
  | "decided";

export function stageOf(question: QuestionView, now: number): Stage {
  if (question.status !== "asked") return "decided";
  return now < question.opensAt - SEALING_GAP ? "sealing" : "opening";
}

/** With nobody to pay and nothing to call, all a vault can do is change. */
export const hasEmptyLists = ({ payees, contracts }: Pick<VaultView, "payees" | "contracts">) =>
  payees.length + contracts.length === 0;

/**
 * Whether the list of requests has to say what to do first, with a button for it. That is so while
 * nothing was asked, or while the lists are empty and nobody is about to change that.
 */
export const needsFirstStep = (vault: VaultView): boolean =>
  vault.questions.length === 0 ||
  (hasEmptyLists(vault) &&
    vault.questions.every(({ status }) => status !== "asked" && status !== "waiting"));

/** Whether a request's name sounds like a change to the vault itself, such as "Add Kwik Print". */
export const isAboutChange = (label: string): boolean =>
  /^\s*(add|allow|remove|replace)\b|\bquantum-safe\b/i.test(label);

/**
 * A request's name must not give the answer away, or everyone would copy it. Returns what to change,
 * or null if it is fine.
 */
export function leakIn(
  label: string,
  { payees, contracts }: Pick<VaultView, "payees" | "contracts">,
): string | null {
  if (/\d[\d,.]*\s*(usdc|xlm|usd|dollars?)\b|[$€£]\s*\d/i.test(label)) {
    return "Leave out the amount. Everyone should find it on their own copy.";
  }
  if (/\d\s*(%|percent|bps|basis points)/i.test(label)) {
    return "Leave out the number. Everyone should find it for themselves.";
  }
  // "Acme-invoice" gives it away as much as "Acme invoice" does.
  const words = (text: string) =>
    ` ${text
      .toLowerCase()
      .replace(/[-_/#&\s]+/g, " ")
      .trim()} `;
  const names = ({ name }: { name: string }) => words(label).includes(words(name));
  // Everyone has to spell a name the same way, so a change may say it. What it must not say is the
  // address behind it, and that wouldn't even fit.
  if (isAboutChange(label)) return null;
  if (payees.some(names)) {
    return "Leave out who gets paid. Everyone should find it on their own copy.";
  }
  // If there is only one thing the vault can do anything with, its name gives nothing away.
  if (payees.length + contracts.length > 1 && contracts.some(names)) {
    return "Leave out which contract it is. Everyone should find that for themselves.";
  }
  return null;
}
