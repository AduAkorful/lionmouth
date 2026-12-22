import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { formatAmount } from "./amount.js";
import type { Payment } from "./vault/index.js";

/** What SEP-53 wallets put in front of a message before hashing and signing it. */
const SEP53_PREFIX = utf8ToBytes("Stellar Signed Message:\n");
const SECRET_BYTES = 16;

export interface Sentence {
  label: string;
  /** The signer's name in the vault. */
  signer: string;
  question: number;
  vault: string;
  payment: Payment;
  /** The asset's decimals. */
  decimals: number;
  secret: Uint8Array;
}

/** A name or label the vault accepts: up to 32 plain characters, with single spaces between words. */
export function isName(text: string): boolean {
  return text.length <= 32 && /^[A-Za-z0-9\-_'&/#]+(?: [A-Za-z0-9\-_'&/#]+)*$/.test(text);
}

/** An asset code: up to 12 letters and digits. */
export function isCode(text: string): boolean {
  return /^[A-Za-z0-9]{1,12}$/.test(text);
}

/**
 * Writes the exact words a signer's wallet shows. The vault writes the same words from the opened
 * answer, so any difference between the two makes the answer worthless. Both are tested against
 * `tests/vectors/sentences.json`.
 */
export function writeSentence(sentence: Sentence): string {
  const { label, signer, question, vault, payment, decimals, secret } = sentence;
  if (![label, signer, payment.payee].every(isName) || !isCode(payment.asset)) {
    throw new RangeError("A name, label or asset code has characters the vault doesn't accept.");
  }
  if (payment.amount <= 0n) throw new RangeError("An amount must be more than zero.");
  if (secret.length !== SECRET_BYTES) throw new RangeError("A secret must be 16 bytes.");
  const amount = formatAmount(payment.amount, decimals);
  return (
    `${label}: pay ${payment.payee} ${amount} ${payment.asset}. ` +
    `Signer ${signer}, question ${question}, vault ${vault}, secret ${bytesToHex(secret)}`
  );
}

/** The hash a SEP-53 wallet signs for a sentence. */
export function hashSentence(sentence: string): Uint8Array {
  return sha256(concatBytes(SEP53_PREFIX, utf8ToBytes(sentence)));
}
