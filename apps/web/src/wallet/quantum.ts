/**
 * Quantum-safe keys, which a wallet makes by signing one fixed sentence. How that works, and why it is
 * safe, is written down in the shared package.
 *
 * A key is only kept until this page is closed or its wallet is disconnected, and never in the
 * browser's storage. After that the wallet makes the same one again.
 */
import type { Key, QuantumSafeKey, Signature } from "@lionmouth/shared";

import { toHex } from "../data/hex.ts";
import { WalletError } from "./error.ts";
import { load } from "./load.ts";
import type { Wallet } from "./wallet.ts";

/** Shows someone these words, and has their wallet sign them. */
export type Ask = (words: string, advice: string | null) => Promise<Uint8Array>;

const library = () => load(import("./library.ts"));
const made = new Map<string, QuantumSafeKey>();

/** The key of a wallet that has made it since the page was opened. */
export const madeKey = (address: string): QuantumSafeKey | null => made.get(address) ?? null;

export function forgetKey(address: string): void {
  made.delete(address);
}

/**
 * The wallet's key. The wallet is only asked if this page doesn't have it yet.
 *
 * Someone who gets a new one signs twice, unless we know that their wallet always signs the same words
 * in the same way. If it didn't, they could never make that key again, and never answer.
 */
export async function quantumSafeKeyOf(
  wallet: Wallet,
  ask: Ask,
  isNew: boolean,
): Promise<QuantumSafeKey> {
  const { address, label } = wallet;
  const known = made.get(address);
  if (known) return known;
  const { KEY_SENTENCE, quantumSafeKey } = await library();
  const signature = await ask(
    KEY_SENTENCE,
    isNew
      ? "Your quantum-safe key is made from this signature, and it never leaves this page."
      : "This makes your quantum-safe key again. You sign it once each time you open Lionmouth.",
  );
  if (isNew && !wallet.isSteady) {
    const again = await ask(
      KEY_SENTENCE,
      `Once more, to check that ${label} always makes the same key.`,
    );
    if (toHex(again) !== toHex(signature)) {
      throw new WalletError(
        "failed",
        `${label} signs the same words differently each time, so it can't make a quantum-safe key that comes back. ` +
          "Go on without one, or use another wallet.",
      );
    }
  }
  const key = quantumSafeKey(signature);
  made.set(address, key);
  return key;
}

/**
 * Signs an answer with whatever the vault knows this signer by. Someone with a quantum-safe key signs
 * with both, and hears it before they sign the answer if their wallet makes another key.
 */
export async function signWith(
  wallet: Wallet,
  key: Key,
  text: string,
  askForKey: Ask,
  askForAnswer: Ask,
): Promise<Signature> {
  if (key.tag === "Ed25519") return { tag: "Ed25519", values: [await askForAnswer(text, null)] };
  const quantumSafe = await quantumSafeKeyOf(wallet, askForKey, false);
  if (toHex(quantumSafe.fingerprint) !== toHex(key.values[1])) {
    throw new WalletError(
      "failed",
      "The multisig knows you by another quantum-safe key than this wallet makes. " +
        "The signers can give you a new one with a change.",
    );
  }
  const { signedByBoth } = await library();
  return signedByBoth(await askForAnswer(text, null), quantumSafe, text);
}
