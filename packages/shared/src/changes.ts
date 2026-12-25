/** Changes to who a vault can pay, what it can call and who its signers are. */
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { StrKey } from "@stellar/stellar-sdk";

import type { KeyView, SignerView, VaultChangeView } from "./api.js";
import { isName, NAME_RULE } from "./names.js";
import { flawInNeeded, LIMITS } from "./setup.js";
import type { Change, Key, Payee, Settings, Signer } from "./vault/index.js";

/** What a change is checked against, as it stands now. */
export interface Lists {
  vault: string;
  settings: Pick<Settings, "contracts" | "rules" | "signers">;
  payees: readonly Payee[];
}

/** A change in the words of its sentence. Every address and key is written in full. */
export function sayChange(change: Change): string {
  switch (change.tag) {
    case "AddPayee":
      return `allow payments to ${place(change.values[0].name, change.values[0].wallet)}`;
    case "RemovePayee":
      return `allow no more payments to ${plain(change.values[0])}`;
    case "AddContract":
      return `allow calls to ${place(change.values[0].name, change.values[0].address)}`;
    case "RemoveContract":
      return `allow no more calls to ${plain(change.values[0])}`;
    case "AddSigner":
      return `add signer ${newSigner(change.values[0])}, ${then(change.values[1])}`;
    case "RemoveSigner":
      return `remove signer ${plain(change.values[0])}, ${then(change.values[1])}`;
    case "ReplaceSigner":
      return `replace signer ${plain(change.values[0])}, new signer ${newSigner(change.values[1])}`;
  }
}

const then = (needed: number) => `then ${needed} answers must match`;
const place = (name: string, address: string) => `${plain(name)} at ${address}`;

/**
 * The keys a new signer answers with follow their wallet. An ordinary one is left out if the address
 * already spells it out.
 */
function newSigner({ name, wallet, key }: Signer): string {
  const { ordinary, quantumSafe } = viewKey(key);
  const own = isOwnKey(wallet, key.values[0]) ? "" : `, key ${ordinary}`;
  return place(name, wallet) + own + (quantumSafe ? `, quantum-safe key ${quantumSafe}` : "");
}

/** Whether an account's address was made from this key. */
const isOwnKey = (wallet: string, key: Uint8Array) =>
  key.length === 32 && StrKey.encodeEd25519PublicKey(key) === wallet;

function plain(name: string): string {
  if (!isName(name)) throw new RangeError("A name has characters the multisig doesn't accept.");
  return name;
}

/**
 * The first reason why nobody should ask for this change, in words, or null if there is none. The vault
 * looks at two more things: whether a contract exists, and whether a name stood for another address
 * before.
 */
export function flawInChange(lists: Lists, change: Change): string | null {
  const { settings, payees } = lists;
  switch (change.tag) {
    case "AddPayee": {
      const [{ name, wallet }] = change.values;
      const others = payees.map(({ name, wallet }) => ({ name, address: wallet }));
      if (payees.length >= LIMITS.listed) return full("payees");
      return flawInPlace(lists, name, wallet, others, "a Stellar address");
    }
    case "AddContract": {
      const [{ name, address }] = change.values;
      if (settings.contracts.length >= LIMITS.listed) return full("contracts");
      return flawInPlace(lists, name, address, settings.contracts, "a contract's address");
    }
    case "RemovePayee": {
      const [name] = change.values;
      return has(payees, name) ? null : `This multisig doesn't know "${name}".`;
    }
    case "RemoveContract": {
      const [name] = change.values;
      return has(settings.contracts, name)
        ? null
        : `"${name}" isn't a contract this multisig can call.`;
    }
    default:
      return flawInSigners(settings, change);
  }
}

const full = (list: "payees" | "contracts") =>
  `A multisig can have up to ${LIMITS.listed} ${list}. Remove one first.`;
const has = (list: readonly { name: string }[], name: string) =>
  list.some((one) => one.name === name);
const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/** `others` are the lines of the list it joins. */
function flawInPlace(
  { vault, settings, payees }: Lists,
  name: string,
  address: string,
  others: readonly { name: string; address: string }[],
  what: "a Stellar address" | "a contract's address",
): string | null {
  if (!isName(name)) return `"${name}" can't be used. ${NAME_RULE}`;
  const taken = [...payees, ...settings.contracts].find((one) => same(one.name, name));
  if (taken) return `${taken.name} is on the multisig's lists already.`;
  const isRightKind =
    StrKey.isValidContract(address) ||
    (what === "a Stellar address" && StrKey.isValidEd25519PublicKey(address));
  if (!isRightKind) return `That isn't ${what}.`;
  if (address === vault) return "That is the address of this multisig.";
  // Two names for one address could never match.
  const other = others.find((one) => one.address === address);
  return other ? `That is ${other.name}'s address, which is on the list already.` : null;
}

type SignerChange = Extract<Change, { tag: "AddSigner" | "RemoveSigner" | "ReplaceSigner" }>;

function flawInSigners({ rules, signers }: Lists["settings"], change: SignerChange): string | null {
  const old = change.tag === "AddSigner" ? null : change.values[0];
  if (old !== null && !has(signers, old)) return `"${old}" isn't a signer of this multisig.`;
  const stay = signers.filter(({ name }) => name !== old);
  if (change.tag === "RemoveSigner") {
    if (stay.length < LIMITS.signers.min) {
      return `A multisig needs at least ${LIMITS.signers.min} signers, so ${old} can only be replaced.`;
    }
    return flawInNeeded(stay.length, change.values[1]);
  }
  const added = change.tag === "AddSigner" ? change.values[0] : change.values[1];
  if (stay.length >= LIMITS.signers.max) {
    return `A multisig can have up to ${LIMITS.signers.max} signers.`;
  }
  if (!isName(added.name)) return `"${added.name}" can't be used. ${NAME_RULE}`;
  if (!StrKey.isValidEd25519PublicKey(added.wallet)) return "That isn't the address of a wallet.";
  const now = signers.find(({ name }) => name === old);
  if (now && JSON.stringify(viewSigner(now)) === JSON.stringify(viewSigner(added))) {
    return `${old} has that wallet already.`;
  }
  const taken = stay.find((one) => same(one.name, added.name));
  if (taken) return `Another signer is called ${taken.name}.`;
  const other = stay.find((one) => one.wallet === added.wallet || shareAKey(one.key, added.key));
  if (other) return `That is ${other.name}'s, and nobody can sign twice.`;
  const needed = change.tag === "AddSigner" ? change.values[1] : rules.needed;
  return flawInNeeded(stay.length + 1, needed);
}

/** One of the two is enough, as the same person could then sign as both signers. */
function shareAKey(one: Key, other: Key): boolean {
  const [a, b] = [viewKey(one), viewKey(other)];
  return a.ordinary === b.ordinary || (a.quantumSafe !== null && a.quantumSafe === b.quantumSafe);
}

export function viewKey({ tag, values }: Key): KeyView {
  return {
    ordinary: bytesToHex(values[0]),
    quantumSafe: tag === "Hybrid" ? bytesToHex(values[1]) : null,
  };
}

function viewSigner({ name, wallet, key }: Signer): SignerView {
  return { name, wallet, key: viewKey(key) };
}

export function viewChange(change: Change): VaultChangeView {
  switch (change.tag) {
    case "AddPayee": {
      const [{ name, wallet }] = change.values;
      return { change: "add-payee", name, address: wallet };
    }
    case "RemovePayee":
      return { change: "remove-payee", name: change.values[0] };
    case "AddContract": {
      const [{ name, address }] = change.values;
      return { change: "add-contract", name, address };
    }
    case "RemoveContract":
      return { change: "remove-contract", name: change.values[0] };
    case "AddSigner":
      return {
        change: "add-signer",
        signer: viewSigner(change.values[0]),
        needed: change.values[1],
      };
    case "RemoveSigner":
      return { change: "remove-signer", name: change.values[0], needed: change.values[1] };
    case "ReplaceSigner":
      return {
        change: "replace-signer",
        name: change.values[0],
        signer: viewSigner(change.values[1]),
      };
  }
}

/** Reads it back. Throws unless it is one. */
export function readChange(view: Record<string, unknown>): Change {
  switch (view["change"]) {
    case "add-payee":
      return {
        tag: "AddPayee",
        values: [{ name: text(view["name"]), wallet: address(view["address"]) }],
      };
    case "remove-payee":
      return { tag: "RemovePayee", values: [text(view["name"])] };
    case "add-contract":
      return {
        tag: "AddContract",
        values: [{ name: text(view["name"]), address: address(view["address"]) }],
      };
    case "remove-contract":
      return { tag: "RemoveContract", values: [text(view["name"])] };
    case "add-signer":
      return { tag: "AddSigner", values: [readSigner(view["signer"]), count(view["needed"])] };
    case "remove-signer":
      return { tag: "RemoveSigner", values: [text(view["name"]), count(view["needed"])] };
    case "replace-signer":
      return { tag: "ReplaceSigner", values: [text(view["name"]), readSigner(view["signer"])] };
    default:
      throw new TypeError("This isn't a change.");
  }
}

function readSigner(view: unknown): Signer {
  const { name, wallet, key } = record(view);
  return { name: text(name), wallet: address(wallet), key: readKey(key) };
}

/** Reads a key back. Throws unless it is one. */
export function readKey(view: unknown): Key {
  const { ordinary, quantumSafe } = record(view);
  if (quantumSafe === null) return { tag: "Ed25519", values: [keyBytes(ordinary)] };
  return { tag: "Hybrid", values: [keyBytes(ordinary), keyBytes(quantumSafe)] };
}

function keyBytes(value: unknown): Uint8Array {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) throw new TypeError("No key.");
  return hexToBytes(value);
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

function text(value: unknown): string {
  if (typeof value !== "string") throw new TypeError("This isn't text.");
  return value;
}

/** The vault can't be given anything else as an address, so one wrong answer would stop the others. */
function address(value: unknown): string {
  const given = text(value);
  if (!StrKey.isValidEd25519PublicKey(given) && !StrKey.isValidContract(given)) {
    throw new TypeError("This isn't an address.");
  }
  return given;
}

function count(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 0xffff_ffff) {
    throw new TypeError("This isn't a number of answers.");
  }
  return Number(value);
}
