import { bytesToHex } from "@noble/hashes/utils.js";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import {
  accountKey,
  fitsKey,
  hasSigned,
  hybridKey,
  KEY_SENTENCE,
  QUANTUM_SAFE,
  quantumSafeKey,
  signedByBoth,
} from "../src/index.js";

/** Always the same wallet, made for these tests only. */
const wallet = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(7));
const keyOf = (wallet: Keypair) => quantumSafeKey(wallet.signMessage(KEY_SENTENCE));
const WORDS = "Invoice 1042: pay Acme 5,000 USDC";

describe("a quantum-safe key from an ordinary wallet", () => {
  // If this ever fails, everyone who has such a key loses it: their wallet would make another one.
  it("never changes", () => {
    expect(KEY_SENTENCE).toBe(
      "Make my quantum-safe key for Lionmouth. Never sign this anywhere else, because whoever has this signature has the key.",
    );
    expect(bytesToHex(keyOf(wallet).fingerprint)).toBe(
      "2de54f26345fc28910c0d128cbb1f283d43b2c14b559dfba05a670d6a1e647f8",
    );
  });

  it("is the same each time the wallet signs, and another one for each wallet", () => {
    const again = Keypair.fromSecret(wallet.secret());
    expect(keyOf(again).publicKey).toEqual(keyOf(wallet).publicKey);
    const others = Array.from({ length: 20 }, () =>
      bytesToHex(keyOf(Keypair.random()).fingerprint),
    );
    expect(new Set(others).size).toBe(20);
  });

  it("isn't made from anything else the wallet signs", () => {
    for (const words of [WORDS, `${KEY_SENTENCE} `, KEY_SENTENCE.toLowerCase(), ""]) {
      const other = quantumSafeKey(wallet.signMessage(words));
      expect(other.fingerprint).not.toEqual(keyOf(wallet).fingerprint);
    }
  });

  it("can't be mistaken for an answer or for joining", () => {
    expect(KEY_SENTENCE).not.toContain(":");
    expect(KEY_SENTENCE).not.toMatch(/^Join /);
  });

  it.each([0, 63, 65])("isn't made from %i bytes", (length) => {
    expect(() => quantumSafeKey(new Uint8Array(length))).toThrow(RangeError);
  });

  it("signs, and its signature fits only those words and that key", () => {
    const { publicKey, sign } = keyOf(wallet);
    const signature = sign(WORDS);
    expect([publicKey.length, signature.length]).toEqual([1_952, 3_309]);
    expect([QUANTUM_SAFE.key, QUANTUM_SAFE.signature]).toEqual([1_952, 3_309]);
    expect(fitsKey({ publicKey, signature }, WORDS)).toBe(true);
    expect(fitsKey({ publicKey, signature }, `${WORDS}0`)).toBe(false);
    expect(fitsKey({ publicKey, signature: signature.slice(1) }, WORDS)).toBe(false);
    expect(fitsKey({ publicKey: publicKey.slice(1), signature }, WORDS)).toBe(false);
    const other = keyOf(Keypair.random());
    expect(fitsKey({ publicKey: other.publicKey, signature }, WORDS)).toBe(false);
  });
});

describe("a signer with both keys", () => {
  const own = keyOf(wallet);
  const other = Keypair.random();
  const key = hybridKey(wallet.publicKey(), own.fingerprint);
  const both = (words = WORDS) => signedByBoth(wallet.signMessage(words), own, words);

  it("has signed if both did", () => {
    expect(hasSigned(key, WORDS, both())).toBe(true);
    expect(hasSigned(key, "something else", both())).toBe(false);
  });

  it("hasn't if only one of them did", () => {
    const ordinary = wallet.signMessage(WORDS);
    expect(hasSigned(key, WORDS, { tag: "Ed25519", values: [ordinary] })).toBe(false);
    expect(hasSigned(key, WORDS, signedByBoth(ordinary, own, "something else"))).toBe(false);
    expect(hasSigned(key, WORDS, signedByBoth(ordinary, keyOf(other), WORDS))).toBe(false);
    expect(hasSigned(key, WORDS, signedByBoth(other.signMessage(WORDS), own, WORDS))).toBe(false);
    expect(hasSigned(key, WORDS, signedByBoth(new Uint8Array(64), own, WORDS))).toBe(false);
    expect(hasSigned(key, WORDS, signedByBoth(new Uint8Array(3), own, WORDS))).toBe(false);
  });

  it("doesn't fit someone the vault knows by their ordinary key", () => {
    expect(hasSigned(accountKey(wallet.publicKey()), WORDS, both())).toBe(false);
  });
});
