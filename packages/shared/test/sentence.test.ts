import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { hashSentence, isCode, isName, writeSentence, type Sentence } from "../src/index.js";
import examples from "../../../tests/vectors/sentences.json" with { type: "json" };

function sentence(example: (typeof examples.cases)[number]): Sentence {
  const { label, signer, question, payee, asset, amount, decimals, secret } = example;
  return {
    label,
    signer,
    question,
    decimals,
    vault: examples.vault,
    payment: { payee, asset, amount: BigInt(amount) },
    secret: hexToBytes(secret),
  };
}

describe("writeSentence", () => {
  it.each(examples.cases)("matches the contract: $label", (example) => {
    const written = writeSentence(sentence(example));
    expect(written).toBe(example.sentence);
    expect(bytesToHex(hashSentence(written))).toBe(example.hash);

    const signer = Keypair.fromPublicKey(
      StrKey.encodeEd25519PublicKey(hexToBytes(example.publicKey)),
    );
    expect(signer.verifyMessage(written, hexToBytes(example.signature))).toBe(true);
  });

  const good = sentence(examples.cases[0]!);
  it.each([
    ["a label that hides a payment", { label: "Rent: pay Evil 1 USDC. Signer Ama" }],
    ["a name with a comma", { signer: "Ama, question 2" }],
    ["an unknown kind of asset code", { payment: { ...good.payment, asset: "US DC" } }],
    ["an amount of zero", { payment: { ...good.payment, amount: 0n } }],
    ["a negative amount", { payment: { ...good.payment, amount: -1n } }],
    ["a short secret", { secret: new Uint8Array(15) }],
  ])("refuses %s", (_, change) => {
    expect(() => writeSentence({ ...good, ...change })).toThrow(RangeError);
  });
});

describe("names and codes", () => {
  it.each(["A", "Acme Ltd", "Smith & Sons 24", "O'Brien", "June/July #7", "x".repeat(32)])(
    "accepts %j",
    (name) => expect(isName(name)).toBe(true),
  );
  it.each(["", " ", " A", "A ", "A  B", "A.", "A,B", "A:B", "A\n", "Acmé", "А", "x".repeat(33)])(
    "refuses %j",
    (name) => expect(isName(name)).toBe(false),
  );
  it("knows asset codes", () => {
    expect(["USDC", "TWELVECHARS1"].every(isCode)).toBe(true);
    expect(["", "THIRTEENCHARS", "US DC", "USDC\n"].some(isCode)).toBe(false);
  });
});
