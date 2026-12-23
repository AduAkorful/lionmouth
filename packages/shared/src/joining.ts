/** Checks that whoever takes a seat in a new vault signed for it with their own keys. */
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { StrKey } from "@stellar/stellar-sdk";

import type { SetupTerms } from "./api.js";
import { accountKey, quantumSafeKey } from "./keys.js";
import { writeJoin } from "./setup.js";
import { hasSigned } from "./signatures.js";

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
