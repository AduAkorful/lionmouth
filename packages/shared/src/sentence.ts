import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { formatAmount } from "./amount.js";
import { sayChange } from "./changes.js";
import { isCode, isName } from "./names.js";
import type { Action, Asset, Call, Payment } from "./vault/index.js";
import { sayCall } from "./words.js";

/** What SEP-53 wallets put in front of a message before hashing and signing it. */
const SEP53_PREFIX = utf8ToBytes("Stellar Signed Message:\n");
const SECRET_BYTES = 16;
/** How much of a SHA-256 goes into the sentence of a call. */
const CODE_BYTES = 16;

export interface Sentence {
  label: string;
  /** The signer's name in the vault. */
  signer: string;
  question: number;
  vault: string;
  action: Action;
  /** The vault's own. */
  assets: readonly Pick<Asset, "code" | "decimals">[];
  secret: Uint8Array;
}

/**
 * Writes the exact words a signer's wallet shows:
 *
 *     Invoice 1042: pay Acme 5,000 USDC. Signer Ama, question 17, vault CA3W..., secret ace0...
 *     Lower fees: on Pool, call set_fee with bps 200. Money out: none. Signer Ama, question 18,
 *     vault CA3W..., code 91bc...
 *     New printer: allow payments to Kwik Print at GBZX.... Signer Ama, question 19, vault CA3W...,
 *     secret 77d1...
 *
 * The vault writes the same words from the opened answer, so any difference between the two makes the
 * answer worthless. Both are tested against `tests/vectors`.
 */
export function writeSentence(sentence: Sentence): string {
  const { label, signer, question, vault, action, assets, secret } = sentence;
  if (secret.length !== SECRET_BYTES) throw new RangeError("A secret must be 16 bytes.");
  // The values of a call can read the same and still differ in kind, so the code stands for them too.
  const proof =
    action.tag === "Call"
      ? `code ${codeFor(secret, action.values[0].args)}`
      : `secret ${bytesToHex(secret)}`;
  return (
    `${name(label)}: ${sayAction(action, assets)}. ` +
    `Signer ${name(signer)}, question ${question}, vault ${vault}, ${proof}`
  );
}

/** What an answer asks the vault to do, in the words of its sentence. */
export function sayAction(action: Action, assets: Sentence["assets"]): string {
  switch (action.tag) {
    case "Pay":
      return `pay ${name(action.values[0].payee)} ${money(action.values[0], assets)}`;
    case "Call":
      return sayAll(action.values[0], assets);
    case "Change":
      return sayChange(action.values[0]);
  }
}

function codeFor(secret: Uint8Array, args: Uint8Array): string {
  return bytesToHex(sha256(concatBytes(secret, args)).subarray(0, CODE_BYTES));
}

function sayAll(
  { contract, function: called, names, args, money: out }: Call,
  assets: Sentence["assets"],
): string {
  const leaves = out.map((payment) => `${money(payment, assets)} to ${name(payment.payee)}`);
  return (
    `on ${name(contract)}, ${sayCall(called, names, args)}. ` +
    `Money out: ${leaves.join(", ") || "none"}`
  );
}

function money({ asset: code, amount }: Payment, assets: Sentence["assets"]): string {
  const asset = assets.find((asset) => asset.code === code);
  if (!asset || !isCode(code)) throw new RangeError("This multisig doesn't hold that asset.");
  if (amount <= 0n) throw new RangeError("An amount must be more than zero.");
  return `${formatAmount(amount, asset.decimals)} ${code}`;
}

function name(text: string): string {
  if (!isName(text))
    throw new RangeError("A name or label has characters the multisig doesn't accept.");
  return text;
}

/** The hash a SEP-53 wallet signs for a sentence. */
export function hashSentence(sentence: string): Uint8Array {
  return sha256(concatBytes(SEP53_PREFIX, utf8ToBytes(sentence)));
}
