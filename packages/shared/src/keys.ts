/** The two kinds of key a signer can have. */
import { StrKey } from "@stellar/stellar-sdk";

import type { Key } from "./vault/index.js";

/** The key of an ordinary Stellar account, for a signer who signs their answers with it. */
export function accountKey(account: string): Key {
  return { tag: "Ed25519", values: [StrKey.decodeEd25519PublicKey(account)] };
}

/** The same with a quantum-safe key next to it, by its SHA-256. Every answer then needs both. */
export function hybridKey(account: string, quantumSafe: Uint8Array): Key {
  return { tag: "Hybrid", values: [StrKey.decodeEd25519PublicKey(account), quantumSafe] };
}
