/** What signers agree to when they join a vault that is being set up. */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { StrKey } from "@stellar/stellar-sdk";

import type { SetupTerms } from "./api.js";
import { isAssetCode } from "./assets.js";
import { accountKey, hybridKey } from "./keys.js";
import { isName, NAME_RULE } from "./names.js";
import type { Key } from "./vault/index.js";

/** The contract's own limits, so people hear about a mistake before anyone signs. */
export const LIMITS = {
  signers: { min: 3, max: 15 },
  /** In seconds: a minute to 14 days. */
  wait: { min: 60, max: 14 * 86_400 },
  /** The most payees a vault can have, and the most contracts. */
  listed: 50,
  /** For a new vault. This keeps its first transaction small. */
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

/** Why a vault with this many signers can't need this many answers, or null if it can. */
export function flawInNeeded(signers: number, needed: number): string | null {
  const { min, max } = neededRange(signers);
  if (Number.isInteger(needed) && needed >= min && needed <= max) return null;
  return min === max
    ? `With ${signers} signers, ${min} signatures are needed, no more and no fewer.`
    : `With ${signers} signers, between ${min} and ${max} signatures can be needed.`;
}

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
  if (!isName(name)) return `The multisig can't be called "${name}". ${NAME_RULE}`;
  if (signers.length < LIMITS.signers.min || signers.length > LIMITS.signers.max) {
    return `A multisig needs between ${LIMITS.signers.min} and ${LIMITS.signers.max} signers.`;
  }
  const flaw = flawInNeeded(signers.length, needed);
  if (flaw) return flaw;
  if (!Number.isInteger(wait) || wait < LIMITS.wait.min || wait > LIMITS.wait.max) {
    return "The wait must be between one minute and 14 days.";
  }
  if (assets.length === 0 || !assets.every(isAssetCode)) return "Pick at least one asset.";
  if (new Set(assets).size < assets.length) return "The same asset is listed twice.";
  if (payees.length + contracts.length === 0) {
    return "A multisig needs someone it can pay or a contract it can call.";
  }
  if (payees.length > LIMITS.payees.max) {
    return `A multisig can have up to ${LIMITS.payees.max} payees.`;
  }
  if (contracts.length > LIMITS.contracts.max) {
    return `A multisig can have up to ${LIMITS.contracts.max} contracts.`;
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
 * will answer with a quantum-safe key as well, the words name it by its SHA-256, in hex.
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
    `It acts when ${terms.needed} of ${terms.signers.length} signers match. ` +
    `Setup ${setup}, terms ${hashTerms(terms)}`
  );
}

/** The key a signer will answer with: their account's, and their quantum-safe one if they have one. */
export function seatKey(wallet: string, quantumSafe: string | null): Key {
  return quantumSafe === null ? accountKey(wallet) : hybridKey(wallet, hexToBytes(quantumSafe));
}
