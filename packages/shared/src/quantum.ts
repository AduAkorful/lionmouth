/**
 * Makes a quantum-safe key out of an ordinary wallet: the wallet signs one fixed sentence, and the key
 * is made from that signature.
 *
 * - The same wallet always makes the same key, because Ed25519 signs the same words in the same way
 *   each time (RFC 8032). So there is nothing to back up, and the key is never stored.
 * - Its signatures also depend on a second secret, which has nothing to do with the public key (the
 *   "prefix" of RFC 8032). Someone who worked out the private number behind a public key could sign in
 *   that wallet's name, but still couldn't make this signature, and so not this key.
 * - Whoever sees the signature has the key. So it never leaves the browser, and the sentence says so.
 *   The key isn't enough on its own either: the vault wants the wallet's signature as well.
 */
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

import { hashSentence } from "./sentence.js";

/**
 * What the wallet signs. A single other letter would make another key for everyone. It has no colon, so
 * it can never be mistaken for an answer.
 */
export const KEY_SENTENCE =
  "Make my quantum-safe key for Lionmouth. " +
  "Never sign this anywhere else, because whoever has this signature has the key.";

const SALT = utf8ToBytes("Lionmouth");
const PURPOSE = utf8ToBytes("ML-DSA-65 key of a signer");

/** The bytes in a quantum-safe key and in its signature, as the standard for ML-DSA-65 sets them. */
export const QUANTUM_SAFE = {
  key: ml_dsa65.lengths.publicKey!,
  signature: ml_dsa65.lengths.signature!,
} as const;

export interface QuantumSafeKey {
  publicKey: Uint8Array;
  /** What the vault keeps of it: its SHA-256, because the key itself is long. */
  fingerprint: Uint8Array;
  sign(sentence: string): Uint8Array;
}

/** The key that belongs to a wallet's signature of `KEY_SENTENCE`. */
export function quantumSafeKey(signature: Uint8Array): QuantumSafeKey {
  if (signature.length !== 64) throw new RangeError("A wallet's signature has 64 bytes.");
  const { publicKey, secretKey } = ml_dsa65.keygen(hkdf(sha256, signature, SALT, PURPOSE, 32));
  return {
    publicKey,
    fingerprint: sha256(publicKey),
    sign: (sentence) => ml_dsa65.sign(hashSentence(sentence), secretKey),
  };
}

/** Whether a quantum-safe signature of a sentence is by this key. */
export function fitsKey(
  { publicKey, signature }: { publicKey: Uint8Array; signature: Uint8Array },
  sentence: string,
): boolean {
  return (
    publicKey.length === QUANTUM_SAFE.key &&
    signature.length === QUANTUM_SAFE.signature &&
    ml_dsa65.verify(signature, hashSentence(sentence), publicKey)
  );
}
