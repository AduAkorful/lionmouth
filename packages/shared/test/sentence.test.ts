import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import {
  type ActionView,
  actionKey,
  type Call,
  hashSentence,
  isCode,
  isName,
  type Payment,
  readAction,
  recordsName,
  type Sentence,
  viewAction,
  writeSentence,
} from "../src/index.js";
import calls from "../../../tests/vectors/calls.json" with { type: "json" };
import changes from "../../../tests/vectors/changes.json" with { type: "json" };
import examples from "../../../tests/vectors/sentences.json" with { type: "json" };

function sentence(example: (typeof examples.cases)[number]): Sentence {
  const { label, signer, question, payee, asset, amount, decimals, secret } = example;
  return {
    label,
    signer,
    question,
    vault: examples.vault,
    assets: [{ code: asset, decimals }],
    action: { tag: "Pay", values: [{ payee, asset, amount: BigInt(amount) }] },
    secret: hexToBytes(secret),
  };
}

function callSentence(example: (typeof calls.cases)[number]): Sentence {
  const { label, signer, question, contract, function: name, names, args, money, secret } = example;
  const payments = money.map(({ payee, asset, amount }) => ({
    payee,
    asset,
    amount: BigInt(amount),
  }));
  const call = { contract, function: name, names, args: hexToBytes(args), money: payments };
  return {
    label,
    signer,
    question,
    vault: calls.vault,
    assets: calls.assets,
    action: { tag: "Call", values: [call] },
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

  it.each(calls.cases)("matches the contract: $sentence", (example) => {
    const written = writeSentence(callSentence(example));
    expect(written).toBe(example.sentence);
    expect(bytesToHex(hashSentence(written))).toBe(example.hash);
  });

  it.each(changes.cases)("matches the contract: $sentence", (example) => {
    const { label, signer, question, secret } = example;
    const { kind, ...rest } = example.change;
    const view = { kind: "change", change: kind, ...rest } as unknown as ActionView;
    const action = readAction(view);
    const { vault } = changes;
    const written = writeSentence({
      ...{ label, signer, question, vault, action, assets: [] },
      secret: hexToBytes(secret),
    });
    expect(written).toBe(example.sentence);
    expect(bytesToHex(hashSentence(written))).toBe(example.hash);
    expect(viewAction(action)).toEqual(view);
  });

  it("tells every two changes apart", () => {
    const keys = changes.cases.map(({ change: { kind, ...rest } }) =>
      actionKey({ kind: "change", change: kind, ...rest } as unknown as ActionView),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("tells a signer's keys apart by either half", () => {
    const [one, two] = ["11".repeat(32), "22".repeat(32)] as [string, string];
    const key = (ordinary: string, quantumSafe: string | null) => {
      const signer = { name: "Yaw", wallet: "G", key: { ordinary, quantumSafe } };
      return actionKey({ kind: "change", change: "replace-signer", name: "Esi", signer });
    };
    const keys = [key(one, null), key(two, null), key(one, one), key(one, two), key(two, one)];
    expect(new Set(keys).size).toBe(keys.length);
  });

  const good = sentence(examples.cases[0]!);
  const payment = good.action.values[0] as Payment;
  const pay = (change: Partial<Payment>): Partial<Sentence> => ({
    action: { tag: "Pay", values: [{ ...payment, ...change }] },
  });
  it.each<[string, Partial<Sentence>]>([
    ["a label that hides a payment", { label: "Rent: pay Evil 1 USDC. Signer Ama" }],
    ["a name with a comma", { signer: "Ama, question 2" }],
    ["a payee with a colon", pay({ payee: "Acme: pay Evil" })],
    ["an asset the vault doesn't hold", pay({ asset: "EURC" })],
    [
      "a code with a space",
      { ...pay({ asset: "US DC" }), assets: [{ code: "US DC", decimals: 7 }] },
    ],
    ["an amount of zero", pay({ amount: 0n })],
    ["a negative amount", pay({ amount: -1n })],
    ["a short secret", { secret: new Uint8Array(15) }],
  ])("refuses %s", (_, change) => {
    expect(() => writeSentence({ ...good, ...change })).toThrow(RangeError);
  });

  const called = callSentence(calls.cases.find((one) => one.money.length > 0)!);
  const call = called.action.values[0] as Call;
  it.each<[string, Partial<Call>]>([
    ["a contract with a comma", { contract: "Pool, call drain" }],
    ["money that isn't more than zero", { money: [{ ...call.money[0]!, amount: 0n }] }],
    ["money for a name with a full stop", { money: [{ ...call.money[0]!, payee: "A. B" }] }],
    ["money the vault doesn't hold", { money: [{ ...call.money[0]!, asset: "EURC" }] }],
  ])("refuses %s in a call", (_, change) => {
    const action = { tag: "Call", values: [{ ...call, ...change }] } as const;
    expect(() => writeSentence({ ...called, action })).toThrow(RangeError);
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
  it("name a file with records after any multisig", () => {
    const named = (name: string) => recordsName({ name, id: `CABCDEFG${"A".repeat(48)}` });
    expect(named("Studio money")).toBe("Studio-money-CABCDEFG-records.csv");
    expect(named("June/July #7")).toBe("June-July-7-CABCDEFG-records.csv");
    expect(named("//")).toBe("Multisig-CABCDEFG-records.csv");
  });
  it("knows asset codes", () => {
    expect(["USDC", "TWELVECHARS1"].every(isCode)).toBe(true);
    expect(["", "THIRTEENCHARS", "US DC", "USDC\n"].some(isCode)).toBe(false);
  });
});
