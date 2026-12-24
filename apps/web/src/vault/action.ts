/** Puts an answer into words: what a signer wants the vault to do. */
import {
  type ActionView,
  base64ToBytes,
  type QuestionView,
  sayArguments,
  type VaultView,
} from "@lionmouth/shared";

import { amountOf, moneyOf, sentence, short } from "../data/words.ts";
import { type ChangeAction, changeFacts, wordsOf } from "./change-words.ts";

/** What people call it. Until the answers open, nobody knows more than that it is a request. */
export const nounOf = (action: ActionView | null): string =>
  action === null ? "request" : { pay: "payment", call: "call", change: "change" }[action.kind];

export interface Fact {
  name: string;
  value: string;
}

type Known = Pick<VaultView, "id" | "assets" | "payees" | "contracts">;

/** Everything an answer says, one line each. */
export function factsOf(action: ActionView, vault: Known): Fact[] {
  if (action.kind === "pay") {
    return [
      { name: "Pays", value: action.payee },
      { name: "Amount", value: moneyOf(action, vault.assets) },
    ];
  }
  if (action.kind === "change") return changeFacts(action);
  return [
    { name: "Contract", value: action.contract },
    { name: "Function", value: action.function },
    ...valuesOf(action, vault),
    { name: "Money out", value: moneyOut(action, vault.assets) },
  ];
}

/** What the vault does, in words that fit each moment. */
export interface Deed {
  /** For the middle of a sentence: "pay Acme 5,000 USDC" or "call set_fee on Pool". */
  act: string;
  /** "Acme was paid 5,000 USDC". */
  done: string;
  /** "Acme gets 5,000 USDC tomorrow at 12:00". */
  at: (when: string) => string;
  /** "Acme is being paid 5,000 USDC". */
  now: string;
  /** "Acme can't be paid yet". */
  stuck: string;
  /** What it says in the row of a settled request: "Acme". */
  brief: string;
}

export function deedOf(action: ActionView, assets: VaultView["assets"]): Deed {
  if (action.kind === "pay") {
    const { payee } = action;
    const money = moneyOf(action, assets);
    return {
      act: `pay ${payee} ${money}`,
      done: `${payee} was paid ${money}`,
      at: (when) => `${payee} gets ${money} ${when}`,
      now: `${payee} is being paid ${money}`,
      stuck: `${payee} can't be paid yet`,
      brief: payee,
    };
  }
  if (action.kind === "call") {
    const call = `${action.function} on ${action.contract}`;
    return {
      act: `call ${call}`,
      done: `The multisig called ${call}`,
      at: (when) => `The multisig calls ${action.function} ${when}`,
      now: `The multisig is calling ${call}`,
      stuck: `${action.function} can't be called yet`,
      brief: call,
    };
  }
  const { who, act, done } = wordsOf(action);
  return {
    act,
    done: `${who} was ${done}`,
    at: (when) => `${who} will be ${done} ${when}`,
    now: `${who} is being ${done}`,
    stuck: `${who} can't be ${done} yet`,
    brief: `${who} ${done}`,
  };
}

/** The same without naming what: "It is paid", and "It is being paid" while it happens. */
export function happens({ kind }: ActionView): { soon: string; now: string } {
  if (kind === "pay") return { soon: "It is paid", now: "It is being paid" };
  return { soon: `The ${kind} is made`, now: `The ${kind} is being made` };
}

/** Whether the answers are known, and all of them are payments. Then the words can say so. */
export const onlyPays = ({
  action,
  answers,
}: Pick<QuestionView, "action" | "answers">): boolean => {
  const known = action ? [action] : answers.map(({ action }) => action);
  return known.length > 0 && known.every(({ kind }) => kind === "pay");
};

/** "400 XLM to Pool", or "None". */
export const moneyOut = (
  { money }: Extract<ActionView, { kind: "call" }>,
  assets: VaultView["assets"],
): string => money.map((one) => `${moneyOf(one, assets)} to ${one.payee}`).join(", ") || "None";

/** Each value the function gets. An address the vault knows is shown by its name. */
function valuesOf({ names, args }: Extract<ActionView, { kind: "call" }>, vault: Known): Fact[] {
  const known = namesOf(vault);
  return sayArguments(names, base64ToBytes(args)).map(({ name, value }) => ({
    name,
    value: known.get(value) ?? value,
  }));
}

/** What the vault calls each address it knows. */
export function namesOf({ id, assets, payees, contracts }: Known): Map<string, string> {
  return new Map([
    [id, "This multisig"],
    ...assets.map(({ code, token }) => [token, `${code} (the asset)`] as const),
    ...payees.map(({ name, wallet }) => [wallet, name] as const),
    ...contracts.map(({ name, address }) => [address, name] as const),
  ]);
}

/** What stands in a ring's mouth: something short in large letters, and what it is under it. */
export interface Headline {
  large: string;
  small: string[];
}

/** "250 XLM", "200 bps in set_fee" or "set_fee on Pool". */
export const inShort = ({ large, small: [first = ""] }: Headline): string => `${large} ${first}`;

/** Longer than this, large letters wouldn't be large any more. */
const SHORT = 14;

/**
 * The part of an answer that says the most. For a call that is whatever the answers don't agree on,
 * or else the money or the first value that fits.
 */
export function headlineOf(
  action: ActionView,
  vault: Known,
  others: readonly ActionView[] = [],
): Headline {
  if (action.kind === "pay") {
    return { large: amountOf(action, vault.assets), small: [action.asset, action.payee] };
  }
  if (action.kind === "change") {
    const { who, done, address } = wordsOf(action);
    const contested = contestedIn(action, others);
    if (contested) {
      // The ring shares its room with another one here, and the heading next to it says the rest.
      const { name, value } = contested;
      return isCode(value)
        ? { large: `…${value.slice(-4)}`, small: [who] }
        : { large: value, small: [name] };
    }
    const isAlone = others.every((other) => other.kind === "change" && wordsOf(other).who === who);
    const at = address && isAlone ? [short(address)] : [];
    const [verb = "", ...rest] = done.split(" ");
    return who.length > SHORT
      ? { large: sentence(verb), small: [who, rest.join(" "), ...at] }
      : { large: who, small: [done, ...at] };
  }
  const plain =
    action.function.length > SHORT
      ? { large: "Call", small: [action.function, `on ${action.contract}`] }
      : { large: action.function, small: [`on ${action.contract}`] };
  const calls = others.filter((other) => other.kind === "call");
  if (others.length > calls.length || calls.some((other) => !isSameFunction(action, other))) {
    return plain;
  }
  const parts = partsOf(action, vault).filter(({ value }) => value.length <= SHORT);
  const differs = parts.find((part) =>
    calls.some(
      (other) => partsOf(other, vault).find(({ id }) => id === part.id)?.value !== part.value,
    ),
  );
  const best = differs ?? parts[0];
  return best
    ? { large: best.value, small: [`${best.name} in ${action.function}`, action.contract] }
    : plain;
}

/** An address or a key. Its last four characters are enough to tell two of them apart in a ring. */
const isCode = (value: string): boolean => /^([CG][A-Z2-7]{55}|[0-9a-f]{64})$/.test(value);

/**
 * What answers for the same change, to the same name, don't agree on, such as the address behind it.
 * A small ring has no room for more than that.
 */
function contestedIn(change: ChangeAction, others: readonly ActionView[]): Fact | undefined {
  const facts = changeFacts(change);
  const theirs = others.map((other) => (other.kind === "change" ? changeFacts(other) : []));
  const [kind, name, ...details] = facts;
  const isSame = (fact: Fact | undefined, all: Fact[]) =>
    all.find((one) => one.name === fact?.name)?.value === fact?.value;
  if (!theirs.every((all) => isSame(kind, all) && isSame(name, all))) return undefined;
  return details.find(
    (fact) =>
      (isCode(fact.value) || fact.value.length <= SHORT) &&
      theirs.some((all) => !isSame(fact, all)),
  );
}

type CallAction = Extract<ActionView, { kind: "call" }>;

const isSameFunction = (a: CallAction, b: CallAction) =>
  a.contract === b.contract && a.function === b.function;

/** What could stand in the mouth. An address says nothing there, even one that has a name. */
function partsOf(call: CallAction, vault: Known) {
  const names = new Set(namesOf(vault).values());
  return [
    ...call.money.map((one, index) => ({
      id: `money ${index}`,
      name: one.asset,
      value: amountOf(one, vault.assets),
    })),
    ...valuesOf(call, vault)
      .filter(({ value }) => !names.has(value))
      .map(({ name, value }) => ({ id: name, name, value })),
  ];
}
