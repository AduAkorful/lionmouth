import { type ChangeKind, formatAmount, type QuestionView } from "@lionmouth/shared";

import type { Person } from "../data/people.ts";
import { timeOf } from "../data/time.ts";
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

/** When it became what it is now. Stellar forgets after a week, and then the opening time is near it. */
export const changedAt = ({ status, history, opensAt }: QuestionView): number =>
  history.filter(({ kind }) => (isDone(kind) ? "done" : kind) === status).at(-1)?.at ??
  // Nothing says when a request was called off, and it may never have opened.
  (status === "called-off" ? (history.at(-1)?.at ?? opensAt) : opensAt);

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
