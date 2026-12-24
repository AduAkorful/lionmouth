/** Puts a robbery into words. */
import {
  type ActionView,
  ASSETS,
  type AttackRequest,
  type AttackView,
  type ChangeKind,
  formatAmount,
  base64ToBytes,
  type QuestionView,
  sayArguments,
  THEFT,
} from "@lionmouth/shared";

import type { Person } from "../data/people.ts";
import { list, sentence } from "../data/words.ts";
import { type Headline, nounOf } from "../vault/action.ts";

export type Kind = AttackRequest["kind"];

const { decimals } = ASSETS.find(({ code }) => code === "XLM")!;
/** The space never breaks, so an amount stays on one line. */
export const xlm = (units: bigint): string => `${formatAmount(units, decimals)}\u00a0XLM`;

export interface Telling {
  title: string;
  says: string;
}

/** An answer in this story is a call to the pool, and always about how much goes where. */
export function headlineOf(action: ActionView, thief: string): Headline {
  if (action.kind !== "call") return { large: nounOf(action), small: [] };
  // The pool wants the owner, the token and the amount. For a withdrawal, also who gets it.
  const [, , units, to] = sayArguments(action.names, base64ToBytes(action.args));
  const goes = to === undefined ? "the pool" : to.value === thief ? "you" : THEFT.payee;
  // It is said as people read it, with commas.
  const amount = BigInt(units!.value.replaceAll(",", ""));
  return { large: formatAmount(amount, decimals), small: [`XLM to ${goes}`] };
}

/** "Ama", or "Ama and Kofi". */
const names = (people: readonly Person[]) => list(people.map(({ name }) => name));

/** Who believed the thief, and who didn't. */
export function sides({ fooled }: AttackView, people: readonly Person[]) {
  const isFooled = ({ wallet }: Person) => fooled.includes(wallet ?? "");
  return { fooled: people.filter(isFooled), awake: people.filter((one) => !isFooled(one)) };
}

/** What the thief did. */
export function attackIn(attack: AttackView, people: readonly Person[]): string {
  const { kind } = attack;
  if (kind === "key") return "You used Esi's key";
  if (kind === "zero") return "You hid a zero from all three";
  return `You sent a false bill to ${names(sides(attack, people).fooled)}`;
}

/** Whether what the vault decided is what the thief wants. */
export const isTheirs = ({ action }: QuestionView, thief: string): boolean =>
  action !== null && headlineOf(action, thief).small[0] === "XLM to you";

/** What came of an attack, once its answers are open. */
export function outcomeOf(
  attack: AttackView,
  question: QuestionView,
  people: readonly Person[],
  thief: string,
): Telling {
  const { fooled, awake } = sides(attack, people);
  const { status, stoppedBy } = question;
  const who = names(fooled);

  if (attack.kind === "zero") {
    return {
      title: "All three signed it, and the multisig still refused",
      says: `They trusted you, so each of them wrote ${xlm(THEFT.taken)} into the call and thought it was ${xlm(THEFT.told)}. But every signer also writes how much money may leave, and they wrote ${xlm(THEFT.told)}. The pool asked for ten times that, so the whole call fails and nothing moves.`,
    };
  }
  if (status === "done" && isTheirs(question, thief)) {
    return {
      title: `You did it. ${xlm(THEFT.falseBill)} is yours`,
      says: `You fooled all three signers at once, and each of them wrote your payment with their own hand. A multisig does what all of its signers ask for, and none can tell that they are wrong. It got out because this one may use a pool that pays anyone. A plain payment only ever reaches the payees on its list, and you aren't on it.`,
    };
  }
  if (attack.kind === "key" && status === "no-match") {
    return {
      title: "One key isn't enough",
      says: `You signed as Esi, and your answer counted. But two answers have to match, and ${names(awake)} know of no refund. Your request doesn't say who gets what, so they had nothing to approve and wrote nothing.`,
    };
  }
  if (status === "waiting" && isTheirs(question, thief)) {
    return {
      title: "So close: two signatures are yours",
      says: `${who} wrote your payment, and two is enough. But ${names(awake)} wrote something else, so the multisig waits a minute before it pays, and any one signer can stop it. Now it depends on ${names(awake)}.`,
    };
  }
  if (status === "stopped" && question.action) {
    const stopper = people.find(({ wallet }) => wallet === stoppedBy)?.name ?? "A signer";
    return {
      title: `${stopper} stopped it, so you get nothing`,
      says: `${who} wrote your payment, and two is enough. But one answer was different, so the multisig waited, and ${stopper} saw why. If nobody had looked for that whole minute, you would have the money. Teams with real money choose a longer wait, such as a day.`,
    };
  }
  if ((status === "waiting" || status === "done") && question.action) {
    return {
      title: `Caught. Only ${who} believed you`,
      says: `${names(awake)} wrote what ${THEFT.payee} really asked for, so that is what the multisig pays. ${who}'s answer stands out, and everyone can see who was fooled. With an approve button, fooling whoever wrote the payment would have been enough.`,
    };
  }
  return {
    title: "Nothing moved",
    says: "Too few of the answers matched. An answer can also come too late when Stellar is slow, and then it doesn't count.",
  };
}

/** One line for each thing that happened on Stellar. */
export function eventIn(
  kind: ChangeKind,
  signer: string | null,
  people: readonly Person[],
): string {
  const name = people.find(({ wallet }) => wallet === signer)?.name ?? "A signer";
  return {
    asked: `${name} asked`,
    sealed: `${name} signed and locked an answer`,
    waiting: "The answers opened. Enough match, so it waits",
    "no-match": "The answers opened. Too few match, so it's over",
    paid: "The multisig paid",
    called: "The multisig made the call",
    changed: "The multisig changed",
    stopped: `${sentence(name)} stopped it`,
  }[kind];
}
