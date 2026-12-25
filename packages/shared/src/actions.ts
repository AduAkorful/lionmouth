/** What a signer can want the vault to do: pay someone, call a contract, or change itself. */
import type { Action, Payee, Payment, Settings } from "./vault/index.js";
import type { ActionView, PaymentView, SignerView, VaultChangeView } from "./api.js";
import { base64ToBytes, bytesToBase64 } from "./base64.js";
import { flawInChange, readChange, viewChange } from "./changes.js";

/** The largest amount the vault can hold. */
const MAX_AMOUNT = 2n ** 127n - 1n;

/** What every token has for taking a holder's money, or for letting someone take it later. */
const SPENDING: ReadonlySet<string> = new Set([
  "approve",
  "burn",
  "burn_from",
  "transfer",
  "transfer_from",
]);

/** Everything an action is checked against, as it stands now. */
export interface Terms {
  vault: string;
  settings: Omit<Settings, "name">;
  payees: readonly Payee[];
}

/**
 * The first reason why nobody should sign this, in words, or null if there is none. These are the
 * vault's own rules, but it only says no when the answers open, and then it is too late to answer again.
 */
export function flawInAction(terms: Terms, action: Action): string | null {
  const flaw = flawInAnswer(terms, action);
  return flaw ?? (action.tag === "Change" ? flawInChange(terms, action.values[0]) : null);
}

/**
 * The first reason why the vault would refuse to open an answer that says this. It only looks at a
 * change once enough signers want it, so an impossible one gets in nobody's way.
 */
export function flawInAnswer({ settings, payees }: Terms, action: Action): string | null {
  if (action.tag === "Change") return null;
  const isPayee = (name: string) => payees.some((payee) => payee.name === name);
  const isContract = (name: string) => settings.contracts.some((one) => one.name === name);
  const flawInMoney = ({ payee, asset, amount }: Payment, known: boolean): string | null => {
    if (!known) return `This multisig doesn't know "${payee}".`;
    if (!settings.assets.some(({ code }) => code === asset)) {
      return `This multisig doesn't hold ${asset}.`;
    }
    return amount > 0n && amount <= MAX_AMOUNT ? null : "An amount must be more than zero.";
  };
  if (action.tag === "Pay") {
    const [payment] = action.values;
    return flawInMoney(payment, isPayee(payment.payee));
  }
  const [call] = action.values;
  const contract = settings.contracts.find((one) => one.name === call.contract);
  if (!contract) return `"${call.contract}" isn't a contract this multisig can call.`;
  if (isSpending(settings, contract.address, call.function)) {
    return `To send ${call.contract} out of the multisig, pay someone instead of calling it.`;
  }
  for (const payment of call.money) {
    const flaw = flawInMoney(payment, isContract(payment.payee) || isPayee(payment.payee));
    if (flaw) return flaw;
  }
  return null;
}

/** Whether a function takes the vault's own money. The vault only lets a payment do that. */
export function isSpending(
  { assets }: Pick<Settings, "assets">,
  contract: string,
  name: string,
): boolean {
  return SPENDING.has(name) && assets.some(({ token }) => token === contract);
}

/** An action as the app and the backend pass it on. */
export function viewAction(action: Action): ActionView {
  if (action.tag === "Pay") return { kind: "pay", ...viewPayment(action.values[0]) };
  if (action.tag === "Change") return { kind: "change", ...viewChange(action.values[0]) };
  const { contract, function: name, names, args, money } = action.values[0];
  return {
    kind: "call",
    contract,
    function: name,
    names: [...names],
    args: bytesToBase64(args),
    money: money.map(viewPayment),
  };
}

/** Reads it back. Throws unless it is one. */
export function readAction(view: unknown): Action {
  if (!isRecord(view)) throw new TypeError("This isn't an action.");
  if (view["kind"] === "pay") return { tag: "Pay", values: [readPayment(view)] };
  if (view["kind"] === "change") return { tag: "Change", values: [readChange(view)] };
  const { kind, contract, function: name, names, args, money } = view;
  if (
    kind !== "call" ||
    typeof contract !== "string" ||
    typeof name !== "string" ||
    !Array.isArray(names) ||
    !names.every((name): name is string => typeof name === "string") ||
    typeof args !== "string" ||
    !Array.isArray(money)
  ) {
    throw new TypeError("This isn't an action.");
  }
  return {
    tag: "Call",
    values: [
      { contract, function: name, names, args: base64ToBytes(args), money: money.map(readPayment) },
    ],
  };
}

/** The same text for the same action, and never for two different ones. */
export function actionKey(view: ActionView): string {
  const money = ({ payee, asset, amount }: PaymentView) => [payee, asset, amount];
  switch (view.kind) {
    case "pay":
      return JSON.stringify(money(view));
    case "call":
      return JSON.stringify([
        view.contract,
        view.function,
        view.names,
        view.args,
        view.money.map(money),
      ]);
    case "change":
      // A list inside a list, so it can't be taken for one of the others.
      return JSON.stringify([changeParts(view)]);
  }
}

function changeParts(view: VaultChangeView): unknown[] {
  const signer = ({ name, wallet, key }: SignerView) => [
    name,
    wallet,
    key.ordinary,
    key.quantumSafe,
  ];
  switch (view.change) {
    case "add-payee":
    case "add-contract":
      return [view.change, view.name, view.address];
    case "remove-payee":
    case "remove-contract":
      return [view.change, view.name];
    case "add-signer":
      return [view.change, signer(view.signer), view.needed];
    case "remove-signer":
      return [view.change, view.name, view.needed];
    case "replace-signer":
      return [view.change, view.name, signer(view.signer)];
  }
}

function viewPayment({ payee, asset, amount }: Payment): PaymentView {
  return { payee, asset, amount: amount.toString() };
}

function readPayment(view: unknown): Payment {
  const { payee, asset, amount } = isRecord(view) ? view : {};
  if (
    typeof payee !== "string" ||
    typeof asset !== "string" ||
    typeof amount !== "string" ||
    !/^[1-9]\d{0,38}$/.test(amount) ||
    BigInt(amount) > MAX_AMOUNT
  ) {
    throw new TypeError("This isn't a payment.");
  }
  return { payee, asset, amount: BigInt(amount) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
