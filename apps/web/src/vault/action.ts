/** Puts an answer into words: what a signer wants the vault to do. */
import {
  type ActionView,
  base64ToBytes,
  type QuestionView,
  sayArguments,
  type VaultView,
} from "@lionmouth/shared";

import { amountOf, moneyOf } from "../data/words.ts";

/** What people call it. Until the answers open, nobody knows more than that it is a request. */
export const nounOf = (action: ActionView | null): string =>
  action === null ? "request" : action.kind === "pay" ? "payment" : "call";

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
  return [
    { name: "Contract", value: action.contract },
    { name: "Function", value: action.function },
    ...valuesOf(action, vault),
    { name: "Money out", value: moneyOut(action, vault.assets) },
  ];
}

/** What the vault does, for the middle of a sentence: "pay Acme 5,000 USDC" or "call set_fee on Pool". */
export const deedOf = (action: ActionView, assets: VaultView["assets"]): string =>
  action.kind === "pay"
    ? `pay ${action.payee} ${moneyOf(action, assets)}`
    : `call ${action.function} on ${action.contract}`;

/** Whether everything it can be about is a payment. Then the words can say so. */
export const onlyPays = (
  { contracts }: Pick<VaultView, "contracts">,
  { action, answers }: Pick<QuestionView, "action" | "answers">,
): boolean => {
  const known = action ? [action] : answers.map(({ action }) => action);
  return known.length > 0 ? known.every(({ kind }) => kind === "pay") : contracts.length === 0;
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
    [id, "This vault"],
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
