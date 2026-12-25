/** Checks and writes down what signers signed. */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

import { fitsKey, type QuantumSafeKey } from "./quantum.js";
import type { Key, Signature } from "./vault/index.js";

/**
 * Whether a signature of a sentence is by this key. Both kinds of key sign the same hash, which is the
 * one that SEP-53 describes.
 */
export function hasSigned(key: Key, sentence: string, signature: Signature): boolean {
  if (key.tag !== signature.tag) return false;
  const account = StrKey.encodeEd25519PublicKey(key.values[0]);
  const [ordinary] = signature.values;
  if (ordinary.length !== 64 || !Keypair.fromPublicKey(account).verifyMessage(sentence, ordinary)) {
    return false;
  }
  if (key.tag === "Ed25519" || signature.tag === "Ed25519") return true;
  const [, publicKey, quantumSafe] = signature.values;
  return (
    bytesToHex(sha256(publicKey)) === bytesToHex(key.values[1]) &&
    fitsKey({ publicKey, signature: quantumSafe }, sentence)
  );
}

/** A wallet's signature of a sentence, and that of the quantum-safe key next to it. */
export function signedByBoth(
  ordinary: Uint8Array,
  quantumSafe: QuantumSafeKey,
  sentence: string,
): Signature {
  return { tag: "Hybrid", values: [ordinary, quantumSafe.publicKey, quantumSafe.sign(sentence)] };
}
