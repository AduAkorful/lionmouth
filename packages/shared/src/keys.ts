/** The two kinds of key a signer can have. */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

import { hashSentence } from "./sentence.js";
import type { Key, Signature } from "./vault/index.js";

/** The bytes in a quantum-safe key and in its signature, as the standard for ML-DSA-65 sets them. */
export const QUANTUM_SAFE = {
  key: ml_dsa65.lengths.publicKey!,
  signature: ml_dsa65.lengths.signature!,
} as const;

/** The key of an ordinary Stellar account, for a signer who signs their answers with it. */
export function accountKey(account: string): Key {
  return { tag: "Ed25519", values: [StrKey.decodeEd25519PublicKey(account)] };
}

/** What the vault keeps of a quantum-safe key: its SHA-256, because the key itself is long. */
export function quantumSafeKey(publicKey: Uint8Array): Key {
  return { tag: "MlDsa65", values: [sha256(publicKey)] };
}

/**
 * Whether a signature of a sentence is by this key. Both kinds of key sign the same hash, which is the
 * one that SEP-53 describes.
 */
export function hasSigned(key: Key, sentence: string, signature: Signature): boolean {
  if (key.tag === "Ed25519" && signature.tag === "Ed25519") {
    if (signature.values[0].length !== 64) return false;
    const account = StrKey.encodeEd25519PublicKey(key.values[0]);
    return Keypair.fromPublicKey(account).verifyMessage(sentence, signature.values[0]);
  }
  if (key.tag !== "MlDsa65" || signature.tag !== "MlDsa65") return false;
  const [publicKey, signed] = signature.values;
  return (
    publicKey.length === QUANTUM_SAFE.key &&
    signed.length === QUANTUM_SAFE.signature &&
    bytesToHex(sha256(publicKey)) === bytesToHex(key.values[0]) &&
    ml_dsa65.verify(signed, hashSentence(sentence), publicKey)
  );
}

/** A quantum-safe key pair made from 32 random bytes. The same bytes always give the same pair. */
export function quantumSafePair(seed: Uint8Array): {
  key: Key;
  sign(sentence: string): Signature;
} {
  const { publicKey, secretKey } = ml_dsa65.keygen(seed);
  return {
    key: quantumSafeKey(publicKey),
    sign: (sentence) => ({
      tag: "MlDsa65",
      values: [publicKey, ml_dsa65.sign(hashSentence(sentence), secretKey)],
    }),
  };
}
