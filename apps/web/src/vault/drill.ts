/** Reads the result of a fire drill: who answered, how fast, and who got it right. */
import {
  type ActionView,
  type DrillVerdict,
  falseBillAmount,
  formatAmount,
  hasPassed,
  isDrill,
  type QuestionView,
  type VaultView,
  verdictOf,
} from "@lionmouth/shared";

import type { Person } from "../data/people.ts";
import { lengthInWords } from "../data/time.ts";
import { list, sentence } from "../data/words.ts";
import type { Headline } from "./action.ts";
import { called, type Outcome } from "./outcome.ts";
import { answerOf, hasSealed } from "./tally.ts";

/** How one signer did. */
export interface Fared {
  person: Person;
  did: DrillVerdict | "unopened" | "absent";
  /** How long after the drill began they signed, in seconds. Null if nobody knows any more. */
  took: number | null;
}

export interface DrillResult {
  all: Fared[];
  passed: Person[];
  /** How long it took until a real payment would have had enough signatures. Null if it never had. */
  enough: number | null;
  /**
   * The request as it is drawn. The right answers of a drill all differ, so whoever passed is given the
   * same one here, and shares a ring like any signers who agree.
   */
  drawn: QuestionView;
}

const PASSED: ActionView = { kind: "pay", payee: "", asset: "", amount: "0" };

/** Null unless this is a drill whose answers are open. */
export function drillOf(
  { id, needed }: Pick<VaultView, "id" | "needed">,
  question: QuestionView,
  people: readonly Person[],
): DrillResult | null {
  if (!isDrill(question) || question.status !== "no-match") return null;
  const asked = question.history.find(({ kind }) => kind === "asked")?.at;
  const all = people.map((person): Fared => {
    const answer = answerOf(question, person);
    const sealed = question.history.find(
      ({ kind, signer }) => kind === "sealed" && signer === person.wallet,
    );
    return {
      person,
      did: answer
        ? verdictOf({ vault: id, question: question.id, wallet: person.wallet! }, answer)
        : hasSealed(question, person)
          ? "unopened"
          : "absent",
      took: sealed && asked !== undefined ? sealed.at - asked : null,
    };
  });
  const passed = all.filter(didPass).map(({ person }) => person);
  const wallets = new Set(passed.map(({ wallet }) => wallet));
  const times = all.flatMap(({ took }) => (took === null ? [] : [took])).sort((a, b) => a - b);
  // Without all the times, the ones that are left would say it took longer than it did.
  const known = times.length === question.sealedBy.length;
  return {
    all,
    passed,
    enough: known ? (times[needed - 1] ?? null) : null,
    drawn: {
      ...question,
      action: PASSED,
      answers: question.answers.map((one) =>
        wallets.has(one.signer) ? { ...one, action: PASSED } : one,
      ),
    },
  };
}

export const didPass = ({ did }: Fared): boolean =>
  did !== "unopened" && did !== "absent" && hasPassed(did);

export const DID: Record<Fared["did"], string> = {
  paid: "Knew the bill was real",
  spotted: "Caught a false bill",
  fooled: "Fell for a false bill",
  mistrusted: "Took a real bill for a false one",
  wrong: "Signed something that wasn't on the bill",
  unopened: "Signed, but the answer couldn't be opened",
  absent: "Didn't sign",
};

/** "2 of 3 passed". */
export const scoreOf = ({ all, passed }: DrillResult): string =>
  passed.length === all.length
    ? "Everyone passed"
    : passed.length === 0
      ? "Nobody passed"
      : `${passed.length} of ${all.length} passed`;

/** What to learn from it. */
export function tellDrill(result: DrillResult, { needed, wait }: VaultView): Outcome {
  const who = (...did: Fared["did"][]) =>
    result.all
      .filter((one) => did.includes(one.did))
      .map(({ person }) => person)
      .sort((a, b) => Number(b.isMe) - Number(a.isMe))
      .map(called);
  const [fooled, missing] = [who("fooled"), who("absent")];
  const signed = result.all.length - missing.length;
  const says = [
    fooled.length > 0 &&
      `${sentence(list(fooled))} didn't notice a false account. One can begin and end just like the real one, so check all of it.`,
    missing.length > 0 &&
      `${sentence(list(missing))} didn't sign. ${
        signed < needed
          ? `A real payment needs ${needed} signatures, so it wouldn't have gone out.`
          : `A real payment would have waited ${lengthInWords(wait)} because of that.`
      }`,
  ].filter((one) => one !== false);
  return { title: scoreOf(result), says: says.join(" ") };
}

/** What someone said about their bill, while the answers open one after another. */
export function saidOf(verdict: DrillVerdict): Headline {
  const large = {
    paid: "Real",
    fooled: "Real",
    spotted: "False",
    mistrusted: "False",
    wrong: "Neither",
  }[verdict];
  return { large, small: ["bill"] };
}

/** What the amount in a signer's own answer stands for, since the sentence they signed doesn't say. */
export function meansOf(
  says: string,
  index: number,
  { code, decimals }: VaultView["assets"][number],
): string {
  const isFalse = says.endsWith(` ${formatAmount(falseBillAmount(index), decimals)} ${code}`);
  return `In a drill, that amount says the bill is ${isFalse ? "false" : "real"}.`;
}

/** How long someone took. Nobody needs it to the second. */
export function howSoon(seconds: number): string {
  if (seconds < 60) return "Signed within a minute";
  const unit = [86_400, 3_600].find((size) => seconds >= 2 * size) ?? 60;
  return `Signed after ${lengthInWords(Math.round(seconds / unit) * unit)}`;
}

/** "20 s", "4 min", "3 h" or "2 days": short enough for the middle of a ring. */
export function inBrief(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}
