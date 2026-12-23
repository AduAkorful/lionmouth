/** What signers agree to when they join a vault that is being set up. */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { StrKey } from "@stellar/stellar-sdk";

import type { SetupTerms } from "./api.js";
import { isAssetCode } from "./assets.js";
import { accountKey, hasSigned, quantumSafeKey } from "./keys.js";
import { isName } from "./sentence.js";
import type { Key } from "./vault/index.js";

/** The contract's own limits, so people hear about a mistake before anyone signs. */
export const LIMITS = {
  signers: { min: 3, max: 15 },
  /** In seconds: a minute to 14 days. */
  wait: { min: 60, max: 14 * 86_400 },
  /** The contract sets no limits. These keep the lists readable and the first transaction small. */
  payees: { max: 20 },
  contracts: { max: 20 },
} as const;

/**
 * How many signatures a vault with this many signers may need: at least two, more than half, and
 * fewer than all, so one lost key never locks the money.
 */
export function neededRange(signers: number): { min: number; max: number } {
  return { min: Math.max(2, Math.floor(signers / 2) + 1), max: signers - 1 };
}

/** What a name can be made of, for people whose own name doesn't fit. */
export const NAME_RULE =
  "Names can have up to 32 of the letters A to Z without accents, digits, spaces and - _ ' & / #.";

/** Something the vault wouldn't accept, and where it is. */
export interface Flaw {
  says: string;
  /** The line it is about, counted from 0. Null if it is about the vault as a whole. */
  line: { list: List; index: number; part: "name" | "address" } | null;
}

type List = "signers" | "payees" | "contracts";

/** The first thing wrong with some terms, in words, or null if the vault would accept them. */
export const checkTerms = (terms: SetupTerms): string | null => flawInTerms(terms)?.says ?? null;

/** The same, for whoever wants to point at the mistake. */
export function flawInTerms(terms: SetupTerms): Flaw | null {
  const { signers, payees, contracts } = terms;
  const says = flawInRules(terms);
  if (says) return { says, line: null };
  const lines = (list: readonly { name: string; wallet: string | null }[]) =>
    list.map(({ name, wallet }) => ({ name, address: wallet }));
  return (
    flawInList("signers", lines(signers)) ??
    flawInList("payees", lines(payees)) ??
    flawInList("contracts", contracts, payees)
  );
}

function flawInRules(terms: SetupTerms): string | null {
  const { name, signers, needed, wait, assets, payees, contracts } = terms;
  if (!isName(name)) return `The vault can't be called "${name}". ${NAME_RULE}`;
  if (signers.length < LIMITS.signers.min || signers.length > LIMITS.signers.max) {
    return `A vault needs between ${LIMITS.signers.min} and ${LIMITS.signers.max} signers.`;
  }
  const { min, max } = neededRange(signers.length);
  if (!Number.isInteger(needed) || needed < min || needed > max) {
    return `With ${signers.length} signers, between ${min} and ${max} signatures can be needed.`;
  }
  if (!Number.isInteger(wait) || wait < LIMITS.wait.min || wait > LIMITS.wait.max) {
    return "The wait must be between one minute and 14 days.";
  }
  if (assets.length === 0 || !assets.every(isAssetCode)) return "Pick at least one asset.";
  if (new Set(assets).size < assets.length) return "The same asset is listed twice.";
  if (payees.length + contracts.length === 0) {
    return "A vault needs someone it can pay or a contract it can call.";
  }
  if (payees.length > LIMITS.payees.max) {
    return `A vault can have up to ${LIMITS.payees.max} payees.`;
  }
  if (contracts.length > LIMITS.contracts.max) {
    return `A vault can have up to ${LIMITS.contracts.max} contracts.`;
  }
  return null;
}

/** `taken` are lines from another list, whose names can't be used again. */
function flawInList(
  list: List,
  lines: readonly { name: string; address: string | null }[],
  taken: readonly { name: string }[] = [],
): Flaw | null {
  const names = new Set(taken.map(({ name }) => name.toLowerCase()));
  /** Whose each address is. */
  const owners = new Map<string, string>();
  for (const [index, { name, address }] of lines.entries()) {
    const wrong = (part: "name" | "address", says: string): Flaw => ({
      says,
      line: { list, index, part },
    });
    if (!isName(name)) return wrong("name", `"${name}" can't be used. ${NAME_RULE}`);
    if (names.has(name.toLowerCase())) {
      const own = lines
        .slice(0, index)
        .some((other) => other.name.toLowerCase() === name.toLowerCase());
      return wrong(
        "name",
        own ? `Two ${list} are called ${name}.` : `A payee is called ${name} already.`,
      );
    }
    names.add(name.toLowerCase());
    if (address === null) continue;
    if (!isRightKind(list, address)) {
      const what = list === "contracts" ? "a contract's address" : "a Stellar address";
      return wrong("address", `${name}'s address isn't ${what}.`);
    }
    // Two signers with one wallet would count twice. Two names for one payee could never match.
    const other = owners.get(address);
    if (other) {
      const what = list === "signers" ? "wallet" : "address";
      return wrong("address", `${other} and ${name} have the same ${what}.`);
    }
    owners.set(address, name);
  }
  return null;
}

/** A payee can be a person or a contract. A signer signs with an ordinary account for now. */
function isRightKind(list: List, address: string): boolean {
  if (list !== "contracts" && StrKey.isValidEd25519PublicKey(address)) return true;
  return list !== "signers" && StrKey.isValidContract(address);
}

/**
 * A fingerprint of everything the signers agree to. Each field has a fixed place, so the same terms
 * always give the same fingerprint and different ones never do.
 */
export function hashTerms(terms: SetupTerms): string {
  const { name, signers, needed, wait, assets, payees, contracts } = terms;
  const fields = [
    name,
    signers.map((signer) => [signer.name, signer.wallet]),
    needed,
    wait,
    assets,
    payees.map((payee) => [payee.name, payee.wallet]),
    contracts.map((contract) => [contract.name, contract.address]),
  ];
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(fields))));
}

/**
 * The words a signer's wallet shows when they take a seat. They prove that this wallet can sign
 * sentences at all, which it must do for every answer, and that its owner saw these terms. If they
 * will answer with a quantum-safe key, the words name it by its SHA-256, in hex.
 *
 * It has no colon, so it can never be mistaken for an answer: those always have one.
 */
export function writeJoin(
  setup: string,
  terms: SetupTerms,
  seat: number,
  quantumSafe: string | null,
): string {
  const signer = terms.signers[seat];
  if (!signer) throw new RangeError("There is no such seat.");
  const key = quantumSafe === null ? "" : ` with quantum-safe key ${quantumSafe}`;
  return (
    `Join ${terms.name} as ${signer.name}${key}. ` +
    `The vault acts when ${terms.needed} of ${terms.signers.length} signers match. ` +
    `Setup ${setup}, terms ${hashTerms(terms)}`
  );
}

/** Whether a wallet really signed for this seat, on these terms and with this quantum-safe key. */
export function hasJoined(
  setup: string,
  terms: SetupTerms,
  seat: number,
  {
    wallet,
    signature,
    quantumSafe,
  }: { wallet: string; signature: string; quantumSafe: string | null },
): boolean {
  if (!StrKey.isValidEd25519PublicKey(wallet) || !/^[0-9a-f]{128}$/.test(signature)) return false;
  if (quantumSafe !== null && !/^[0-9a-f]{64}$/.test(quantumSafe)) return false;
  return hasSigned(accountKey(wallet), writeJoin(setup, terms, seat, quantumSafe), {
    tag: "Ed25519",
    values: [hexToBytes(signature)],
  });
}

/**
 * The SHA-256 of a quantum-safe key, in hex, if its owner showed that they can sign for this seat with
 * it. Null if they didn't. Nobody could answer with a key that doesn't work.
 */
export function provenKey(
  setup: string,
  terms: SetupTerms,
  seat: number,
  { key, signature }: { key: string; signature: string },
): string | null {
  const publicKey = hexToBytes(key);
  const kept = quantumSafeKey(publicKey);
  const name = bytesToHex(kept.values[0]);
  const values = [publicKey, hexToBytes(signature)] as const;
  const works = hasSigned(kept, writeJoin(setup, terms, seat, name), { tag: "MlDsa65", values });
  return works ? name : null;
}

/** The key a signer will answer with: their quantum-safe one, or else that of their account. */
export function seatKey(wallet: string, quantumSafe: string | null): Key {
  return quantumSafe === null
    ? accountKey(wallet)
    : { tag: "MlDsa65", values: [hexToBytes(quantumSafe)] };
}
