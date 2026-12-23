/** The two kinds of key a signer can have. */
import { sha256 } from "@noble/hashes/sha2.js";
import { StrKey } from "@stellar/stellar-sdk";

import type { Key } from "./vault/index.js";

/** The key of an ordinary Stellar account, for a signer who signs their answers with it. */
export function accountKey(account: string): Key {
  return { tag: "Ed25519", values: [StrKey.decodeEd25519PublicKey(account)] };
}

/** What the vault keeps of a quantum-safe key: its SHA-256, because the key itself is long. */
export function quantumSafeKey(publicKey: Uint8Array): Key {
  return { tag: "MlDsa65", values: [sha256(publicKey)] };
}
