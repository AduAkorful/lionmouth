import { hexToBytes } from "@noble/hashes/utils.js";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { Buffer, timelockEncrypt } from "tlock-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  accountKey,
  type Action,
  type Call,
  type Change,
  fetchKey,
  hybridKey,
  KEY_SENTENCE,
  lock,
  NotYet,
  openAnswers,
  type Payment,
  quantumSafeKey,
  type Question,
  type Seal,
  sealAnswer,
  type Settings,
  signedByBoth,
  type SignSentence,
  unlock,
} from "../src/index.js";
import { offlineDrand, PUBLISHED, PUBLISHED_AT } from "./drand.js";

const VAULT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const TOKEN = StrKey.encodeContract(new Uint8Array(32).fill(6));
const POOL = StrKey.encodeContract(new Uint8Array(32).fill(8));
const keys = { Ama: Keypair.random(), Kofi: Keypair.random(), Esi: Keypair.random() };
type Name = keyof typeof keys;
/** Esi answers with a quantum-safe key as well, which their ordinary wallet made. */
const quantum = quantumSafeKey(keys.Esi.signMessage(KEY_SENTENCE));
const signers: Record<Name, SignSentence> = {
  Ama: async (sentence) => ({ tag: "Ed25519", values: [keys.Ama.signMessage(sentence)] }),
  Kofi: async (sentence) => ({ tag: "Ed25519", values: [keys.Kofi.signMessage(sentence)] }),
  Esi: async (sentence) => signedByBoth(keys.Esi.signMessage(sentence), quantum, sentence),
};

const settings: Settings = {
  name: "Studio money",
  signers: Object.entries(keys).map(([name, key]) => ({
    name,
    wallet: key.publicKey(),
    key:
      name === "Esi"
        ? hybridKey(key.publicKey(), quantum.fingerprint)
        : accountKey(key.publicKey()),
  })),
  rules: { needed: 2, wait: 86_400n },
  assets: [{ code: "USDC", token: TOKEN, decimals: 7 }],
  contracts: [
    { name: "Pool", address: POOL },
    { name: "Our token", address: TOKEN },
  ],
};
const payees = [{ name: "Acme", wallet: keys.Kofi.publicKey() }];
const question: Question = {
  id: 17,
  label: "Invoice 1042",
  asked_by: keys.Ama.publicKey(),
  opens_at: BigInt(PUBLISHED_AT),
  status: { tag: "Asked", values: undefined },
  answers: [],
};
const payment: Payment = { payee: "Acme", asset: "USDC", amount: 50_000_000_000n };
const pay = (change: Partial<Payment> = {}): Action => ({
  tag: "Pay",
  values: [{ ...payment, ...change }],
});
/** `set_fee` with one number, 200. */
const args = hexToBytes("00000010000000010000000100000003000000c8");
const call = (change: Partial<Call> = {}): Action => ({
  tag: "Call",
  values: [{ contract: "Pool", function: "set_fee", names: ["bps"], args, money: [], ...change }],
});

const change = (change: Change): Action => ({ tag: "Change", values: [change] });

let drand: ReturnType<typeof offlineDrand>;
beforeEach(() => {
  drand = offlineDrand();
});

function seal(name: Name, change: Partial<Parameters<typeof sealAnswer>[0]> = {}) {
  const signer = settings.signers.find((signer) => signer.name === name)!;
  return sealAnswer({
    vault: VAULT,
    settings,
    payees,
    question,
    signer,
    action: pay(),
    sign: signers[name],
    drand,
    ...change,
  });
}

function open(seals: Partial<Record<Name, Seal>>) {
  const byWallet = new Map(
    Object.entries(seals).map(([name, s]) => [keys[name as Name].publicKey(), s]),
  );
  return openAnswers({
    vault: VAULT,
    settings,
    payees,
    question,
    seals: byWallet,
    drand,
  });
}

describe("lock", () => {
  const secret = new Uint8Array(16).fill(9);

  it("opens with the key published at the opening time", async () => {
    const remove = change({ tag: "RemovePayee", values: ["Acme"] });
    for (const action of [pay(), call(), call({ money: [payment], names: [] }), remove]) {
      drand.asked.length = 0;
      const locked = await lock({ action, secret }, PUBLISHED_AT, drand);
      expect(await unlock(locked, drand)).toEqual({ action, secret });
      expect(drand.asked).toEqual([PUBLISHED.round]);
    }
  });

  it("fits in the vault, even with the longest call it takes", async () => {
    const names = Array.from({ length: 24 }, (_, i) =>
      `a_name_of_thirty_two_letters_${i}`.padEnd(32, "_"),
    );
    const money = [payment, payment, payment];
    const longest = call({ names, args: new Uint8Array(2_048), money });
    const locked = await lock({ action: longest, secret }, PUBLISHED_AT, drand);
    expect(locked.length).toBeLessThan(8_192);
  });

  it("never uses a key published before the opening time", async () => {
    for (const [opensAt, round] of [
      [PUBLISHED_AT - 2, PUBLISHED.round],
      [PUBLISHED_AT, PUBLISHED.round],
      [PUBLISHED_AT + 1, PUBLISHED.round + 1],
    ] as const) {
      drand.asked.length = 0;
      await unlock(await lock({ action: pay(), secret }, opensAt, drand), drand).catch(() => {});
      expect(drand.asked).toEqual([round]);
    }
  });

  it("stays shut until its key is published", async () => {
    const locked = await lock({ action: pay(), secret }, PUBLISHED_AT + 3, drand);
    await expect(unlock(locked, drand)).rejects.toThrow();
  });

  it("refuses contents that aren't an answer", async () => {
    const secret = "00".repeat(16);
    const good = { kind: "pay", payee: "Acme", asset: "USDC", amount: "5" };
    const made = { kind: "call", contract: "Pool", function: "f", names: [], args: "", money: [] };
    for (const contents of [
      "hello",
      "null",
      "[]",
      JSON.stringify({ secret }),
      JSON.stringify({ action: null, secret }),
      JSON.stringify({ action: { ...good, kind: "burn" }, secret }),
      JSON.stringify({ action: { ...good, amount: "-5" }, secret }),
      JSON.stringify({ action: { ...good, amount: "0" }, secret }),
      JSON.stringify({ action: { ...good, amount: 5 }, secret }),
      JSON.stringify({ action: { ...good, amount: (2n ** 127n).toString() }, secret }),
      JSON.stringify({ action: { ...good, amount: "9".repeat(40) }, secret }),
      JSON.stringify({ action: { ...good, payee: undefined }, secret }),
      JSON.stringify({ action: good, secret: "00" }),
      JSON.stringify({ action: { ...made, names: [1] }, secret }),
      JSON.stringify({ action: { ...made, args: "%" }, secret }),
      JSON.stringify({ action: { ...made, money: [{ ...good, amount: "x" }] }, secret }),
      JSON.stringify({ action: { ...made, money: [null] }, secret }),
      JSON.stringify({ action: { ...made, money: undefined }, secret }),
      JSON.stringify({ action: { ...made, function: undefined }, secret }),
    ]) {
      const locked = await timelockEncrypt(PUBLISHED.round, Buffer.from(contents), drand);
      await expect(unlock(new TextEncoder().encode(locked), drand), contents).rejects.toThrow();
    }
  });
});

describe("sealAnswer", () => {
  it("asks the wallet to sign one readable sentence", async () => {
    const shown: string[] = [];
    const sealed = await seal("Ama", {
      sign: async (sentence) => {
        shown.push(sentence);
        return signers.Ama(sentence);
      },
    });
    expect(shown).toEqual([sealed.sentence]);
    expect(sealed.sentence).toMatch(
      /^Invoice 1042: pay Acme 5,000 USDC\. Signer Ama, question 17, vault C[A-Z2-7]{55}, secret [0-9a-f]{32}$/,
    );
  });

  it("hides the same answer differently every time", async () => {
    const [first, second] = [await seal("Ama"), await seal("Ama")];
    expect(first.hash).not.toEqual(second.hash);
    expect(first.locked).not.toEqual(second.locked);
  });

  it("notices a wallet that signs with the wrong key, or signs something else", async () => {
    const wrongWords: SignSentence = async () => signers.Ama("something else");
    const other = quantumSafeKey(keys.Kofi.signMessage(KEY_SENTENCE));
    /** Esi's signatures, with some of them replaced by others that are genuine too. */
    const mixed =
      ({ key = quantum, by = keys.Esi, says = "" }): SignSentence =>
      async (sentence) =>
        signedByBoth(by.signMessage(sentence), key, says || sentence);
    const tooShort = new Uint8Array(3);
    const short: SignSentence = async () => ({ tag: "Ed25519", values: [tooShort] });
    const refused: [Name, SignSentence][] = [
      ["Ama", signers.Kofi],
      ["Ama", signers.Esi],
      ["Ama", wrongWords],
      ["Ama", short],
      ["Esi", signers.Ama],
      // Neither of the two is enough alone.
      ["Esi", async (words) => ({ tag: "Ed25519", values: [keys.Esi.signMessage(words)] })],
      ["Esi", mixed({ by: keys.Ama })],
      ["Esi", mixed({ key: other })],
      ["Esi", mixed({ says: "something else" })],
      ["Esi", async () => signedByBoth(keys.Esi.signMessage("something else"), quantum, "")],
      ["Esi", async () => ({ tag: "Hybrid", values: [tooShort, tooShort, tooShort] })],
    ];
    for (const [name, sign] of refused) {
      await expect(seal(name, { sign })).rejects.toThrow("different key");
    }
  });

  it("can be signed with a quantum-safe key as well", async () => {
    const { signature, sentence, answer } = await seal("Esi", { action: call() });
    expect(signature.tag).toBe("Hybrid");
    expect(signature.values.map((part) => part.length)).toEqual([64, 1_952, 3_309]);
    expect(sentence).toMatch(
      /^Invoice 1042: on Pool, call set_fee with bps 200\. Money out: none\. Signer Esi, question 17, vault C[A-Z2-7]{55}, code [0-9a-f]{32}$/,
    );
    expect(answer.action).toEqual(call());
  });

  it.each<[string, Action, string]>([
    ["an unknown payee", pay({ payee: "Nobody" }), "Nobody"],
    ["a contract as a payee", pay({ payee: "Pool" }), "Pool"],
    ["an asset the vault doesn't hold", pay({ asset: "EURC" }), "EURC"],
    ["an amount of zero", pay({ amount: 0n }), "more than zero"],
    ["an amount no vault can hold", pay({ amount: 2n ** 127n }), "more than zero"],
    ["a contract that isn't on the list", call({ contract: "Acme" }), "Acme"],
    ["taking money with a call", call({ contract: "Our token", function: "burn" }), "pay someone"],
    ["money for a stranger", call({ money: [{ ...payment, payee: "Nobody" }] }), "Nobody"],
    ["a call that can't be said", call({ args: args.subarray(1) }), "put into words"],
  ])("refuses %s before the wallet is asked", async (_, action, reason) => {
    const sign = vi.fn(signers.Ama);
    await expect(seal("Ama", { action, sign })).rejects.toThrow(reason);
    expect(sign).not.toHaveBeenCalled();
  });

  it.each<[string, Action]>([
    ["minting its own token", call({ contract: "Our token", function: "mint" })],
    ["a transfer by a contract that isn't an asset", call({ function: "transfer" })],
    ["money for a contract", call({ money: [{ ...payment, payee: "Pool" }] })],
    ["money for a payee", call({ money: [payment] })],
  ])("allows %s", async (_, action) => {
    expect((await seal("Ama", { action })).answer.action).toEqual(action);
  });
});

describe("openAnswers", () => {
  it("returns every answer it can read, in the vault's order", async () => {
    const [ama, kofi] = [await seal("Ama"), await seal("Kofi", { action: call() })];
    const esi = await seal("Esi", { action: call() });
    expect(await open({ Esi: esi, Kofi: kofi, Ama: ama })).toEqual({
      answers: [ama.answer, kofi.answer, esi.answer],
      unusable: [],
    });
  });

  it("points out a locked copy that isn't what was signed", async () => {
    const [ama, kofi] = [await seal("Ama"), await seal("Kofi")];
    const swapped = { hash: ama.hash, locked: kofi.locked };
    const garbage = { hash: kofi.hash, locked: new TextEncoder().encode("garbage") };
    expect(await open({ Ama: swapped, Kofi: garbage })).toEqual({
      answers: [],
      unusable: [keys.Ama.publicKey(), keys.Kofi.publicKey()],
    });
  });

  it("leaves out an answer the vault would refuse, so it can't block the others", async () => {
    // Someone can seal whatever they like without this library.
    const more = [...payees, { name: "Nobody", wallet: VAULT }];
    const stranger = await seal("Ama", { action: pay({ payee: "Nobody" }), payees: more });
    const kofi = await seal("Kofi");
    expect(await open({ Ama: stranger, Kofi: kofi })).toEqual({
      answers: [kofi.answer],
      unusable: [keys.Ama.publicKey()],
    });
  });

  it("passes on a change that nobody should ask for, because the vault only looks at it if it wins", async () => {
    const impossible = change({ tag: "RemovePayee", values: ["Nobody"] });
    await expect(seal("Ama", { action: impossible })).rejects.toThrow("doesn't know");
    const more = [...payees, { name: "Nobody", wallet: VAULT }];
    const ama = await seal("Ama", { action: impossible, payees: more });
    expect(await open({ Ama: ama })).toEqual({ answers: [ama.answer], unusable: [] });
  });

  it("treats an answer locked for another time as unusable", async () => {
    const early = await lock(
      { action: pay(), secret: new Uint8Array(16) },
      PUBLISHED_AT - 60,
      drand,
    );
    const [ama, kofi] = [await seal("Ama"), await seal("Kofi")];
    expect(await open({ Ama: { hash: ama.hash, locked: early }, Kofi: kofi })).toEqual({
      answers: [kofi.answer],
      unusable: [keys.Ama.publicKey()],
    });
  });

  it("fails, instead of blaming the answers, while the key isn't available", async () => {
    const seals = new Map([[keys.Ama.publicKey(), await seal("Ama")]]);
    const later = { ...question, opens_at: BigInt(PUBLISHED_AT + 3) };
    const input = { vault: VAULT, settings, payees: [], seals };
    await expect(openAnswers({ ...input, question: later, drand })).rejects.toThrow("published");

    const broken = { ...drand, get: () => Promise.reject(new Error("drand is down")) };
    await expect(openAnswers({ ...input, question, drand: broken })).rejects.toThrow("down");
  });

  it("waits for a clock that is slow, instead of blaming the answers", async () => {
    // Half a second before the key is published, by this computer's clock.
    const opensAt = PUBLISHED_AT - 1;
    const early = { ...question, opens_at: BigInt(opensAt) };
    const seals = new Map([[keys.Ama.publicKey(), await seal("Ama")]]);
    const input = {
      vault: VAULT,
      settings,
      payees: [],
      seals,
      question: early,
      drand,
    };
    vi.useFakeTimers({ toFake: ["Date"], now: PUBLISHED_AT * 1000 - 500 });
    try {
      await expect(openAnswers(input)).rejects.toThrow(NotYet);
    } finally {
      vi.useRealTimers();
    }
  });

  it("checks the key once, however many answers there are", async () => {
    const key = await fetchKey(PUBLISHED_AT, drand);
    expect(drand.options.disableBeaconVerification).toBe(false);
    expect(key.options.disableBeaconVerification).toBe(true);
  });

  it("refuses a forged key", async () => {
    const forged = { ...PUBLISHED, signature: PUBLISHED.signature.replace("b4", "b5") };
    const lying = { ...drand, get: async () => forged };
    await expect(fetchKey(PUBLISHED_AT, lying)).rejects.toThrow();
  });
});
