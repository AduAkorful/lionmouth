import {
  type ChangeKind,
  type ChangeView,
  formatAmount,
  type QuestionView,
} from "@lionmouth/shared";

import type { Person } from "../data/people.ts";
import { now, timeOf } from "../data/time.ts";
import { nounOf } from "./action.ts";
import { hasSealed, isLate, SEALING_GAP, standingOf, wasOpened } from "./tally.ts";

export const formatUnits = (units: string, decimals: number) =>
  formatAmount(BigInt(units), decimals);

interface Moment {
  /** Whoever is looking is filling in their answer. */
  signing?: boolean;
  /** The time, where it decides whether someone can still sign. */
  now?: number;
}

/** What a signer's seat says under their name. */
export function seatWords(
  question: QuestionView,
  person: Person,
  { signing = false, now }: Moment = {},
): string {
  if (question.status === "asked") {
    if (hasSealed(question, person)) {
      const sealed = question.history.find(
        ({ kind, signer }) => kind === "sealed" && signer === person.wallet,
      );
      return sealed ? `Signed ${timeOf(sealed.at)}` : "Signed";
    }
    if (now !== undefined && now >= question.opensAt - SEALING_GAP) return "Didn't sign";
    return signing && person.isMe ? "Signing now" : "Not signed yet";
  }
  if (!wasOpened(question)) {
    return standingOf(question, person) === "signed" ? "Signed" : "Didn't sign";
  }
  return {
    signed: "Signed",
    differs: "Doesn't match",
    unopened: "Not opened",
    absent: "Didn't sign",
  }[standingOf(question, person)];
}

/** Where a signer asks the others to add their quantum-safe key. */
export const KEY_PATH = "/ask?about=key";

/** What to send to the other signers. Lionmouth itself only reaches those who turned on reminders. */
export const linkToVault = (vault: string) => `${location.origin}/v/${vault}`;
export const linkTo = (vault: string, question: number) => `${linkToVault(vault)}/q/${question}`;

/** What made it what it is now. A payment can be known a few seconds before its transaction is. */
const turnOf = ({ status, history }: QuestionView): ChangeView | undefined =>
  history.filter(({ kind }) => (isDone(kind) ? "done" : kind) === status).at(-1);

/** When it became what it is now. Stellar forgets after a week, and then the opening time is near it. */
export function changedAt(question: QuestionView, at = now()): number {
  const { status, history, opensAt } = question;
  const known = turnOf(question)?.at;
  if (known !== undefined) return known;
  const last = history.at(-1);
  // Nothing says when a request was called off, and it may never have opened.
  if (status === "called-off") return last?.at ?? opensAt;
  // It waited until a moment ago, which can be days after it opened.
  return last?.kind === "waiting" ? at : opensAt;
}

/** The transaction that shows how it ended. Time alone ends some, and then the last thing before it does. */
export const proofOf = (question: QuestionView): string | undefined =>
  (["expired", "called-off"].includes(question.status) ? question.history.at(-1) : turnOf(question))
    ?.transaction;

/** Whether the vault did what was asked for. */
export const isDone = (kind: ChangeKind): boolean =>
  kind === "paid" || kind === "called" || kind === "changed";

/** Whether a decision waits, and a signer can still stop it in peace. */
export const isWaiting = ({ status, waitsUntil }: QuestionView, now: number): boolean =>
  status === "waiting" && waitsUntil !== null && waitsUntil > now;

/** Whether it should have been done by now, but something is in the way. */
export const isHeldUp = (question: QuestionView, now: number): boolean =>
  question.problem !== null &&
  (isLate(question, now) || (question.status === "waiting" && !isWaiting(question, now)));

/** Why a request that is held up isn't done, in as few words as fit on a card. */
export const cantAct = ({ status, short, action }: QuestionView): string =>
  short
    ? "the multisig is short of money"
    : status === "asked"
      ? "it can't be opened"
      : `the ${nounOf(action)} can't be made`;

/** Why nothing was decided, when it wasn't that the answers differed. */
export const tooFew = (signed: number): string =>
  signed === 0
    ? "Nobody signed in time"
    : signed === 1
      ? "Only one signed in time"
      : "Too few signed";
