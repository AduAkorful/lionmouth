import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { Buffer, timelockEncrypt } from "tlock-js";
import { beforeEach, describe, expect, it } from "vitest";

import {
  fetchKey,
  lock,
  openAnswers,
  sealAnswer,
  unlock,
  type Payment,
  type Question,
  type Seal,
  type Settings,
  type SignMessage,
} from "../src/index.js";
import { offlineDrand, PUBLISHED, PUBLISHED_AT } from "./drand.js";

const VAULT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const keys = { Ama: Keypair.random(), Kofi: Keypair.random(), Esi: Keypair.random() };
type Name = keyof typeof keys;

const settings: Settings = {
  signers: Object.entries(keys).map(([name, key]) => ({
    name,
    wallet: key.publicKey(),
    key: key.rawPublicKey(),
  })),
  rules: { needed: 2, wait: 86_400n },
  assets: [{ code: "USDC", token: VAULT, decimals: 7 }],
};
const question: Question = {
  id: 17,
  label: "Invoice 1042",
  asked_by: keys.Ama.publicKey(),
  opens_at: BigInt(PUBLISHED_AT),
  status: { tag: "Asked", values: undefined },
  answers: [],
};
const payment: Payment = { payee: "Acme", asset: "USDC", amount: 50_000_000_000n };

let drand: ReturnType<typeof offlineDrand>;
beforeEach(() => {
  drand = offlineDrand();
});

function seal(name: Name, change: Partial<Parameters<typeof sealAnswer>[0]> = {}) {
  const signer = settings.signers.find((signer) => signer.name === name)!;
  const signMessage: SignMessage = async (sentence) => keys[name].signMessage(sentence);
  return sealAnswer({
    vault: VAULT,
    settings,
    question,
    signer,
    payment,
    signMessage,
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
    payees: [{ name: "Acme", wallet: VAULT }],
    question,
    seals: byWallet,
    drand,
  });
}

describe("lock", () => {
  const secret = new Uint8Array(16).fill(9);

  it("opens with the key published at the opening time", async () => {
    const locked = await lock({ payment, secret }, PUBLISHED_AT, drand);
    expect(await unlock(locked, drand)).toEqual({ payment, secret });
    expect(drand.asked).toEqual([PUBLISHED.round]);
    expect(locked.length).toBeLessThan(2_048);
  });

  it("never uses a key published before the opening time", async () => {
    for (const [opensAt, round] of [
      [PUBLISHED_AT - 2, PUBLISHED.round],
      [PUBLISHED_AT, PUBLISHED.round],
      [PUBLISHED_AT + 1, PUBLISHED.round + 1],
    ] as const) {
      drand.asked.length = 0;
      await unlock(await lock({ payment, secret }, opensAt, drand), drand).catch(() => {});
      expect(drand.asked).toEqual([round]);
    }
  });

  it("stays shut until its key is published", async () => {
    const locked = await lock({ payment, secret }, PUBLISHED_AT + 3, drand);
    await expect(unlock(locked, drand)).rejects.toThrow();
  });

  it("refuses contents that aren't an answer", async () => {
    const good = { payee: "Acme", asset: "USDC", amount: "5", secret: "00".repeat(16) };
    for (const contents of [
      "hello",
      "null",
      "[]",
      JSON.stringify({ ...good, amount: "-5" }),
      JSON.stringify({ ...good, amount: "0" }),
      JSON.stringify({ ...good, amount: 5 }),
      JSON.stringify({ ...good, amount: (2n ** 127n).toString() }),
      JSON.stringify({ ...good, amount: "9".repeat(40) }),
      JSON.stringify({ ...good, secret: "00" }),
      JSON.stringify({ ...good, payee: undefined }),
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
      signMessage: async (sentence) => {
        shown.push(sentence);
        return keys.Ama.signMessage(sentence);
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
    const wrongKey: SignMessage = async (sentence) => keys.Kofi.signMessage(sentence);
    const wrongWords: SignMessage = async () => keys.Ama.signMessage("something else");
    await expect(seal("Ama", { signMessage: wrongKey })).rejects.toThrow("different key");
    await expect(seal("Ama", { signMessage: wrongWords })).rejects.toThrow("different key");
  });

  it("refuses an asset the vault doesn't hold", async () => {
    await expect(seal("Ama", { payment: { ...payment, asset: "EURC" } })).rejects.toThrow(
      RangeError,
    );
  });
});

describe("openAnswers", () => {
  it("returns every answer it can read, in the vault's order", async () => {
    const [ama, kofi] = [await seal("Ama"), await seal("Kofi")];
    expect(await open({ Kofi: kofi, Ama: ama })).toEqual({
      answers: [ama.answer, kofi.answer],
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
    const stranger = await seal("Ama", { payment: { ...payment, payee: "Nobody" } });
    const kofi = await seal("Kofi");
    expect(await open({ Ama: stranger, Kofi: kofi })).toEqual({
      answers: [kofi.answer],
      unusable: [keys.Ama.publicKey()],
    });
  });

  it("treats an answer locked for another time as unusable", async () => {
    const early = await lock({ payment, secret: new Uint8Array(16) }, PUBLISHED_AT - 60, drand);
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

  it("refuses a forged key", async () => {
    const forged = { ...PUBLISHED, signature: PUBLISHED.signature.replace("b4", "b5") };
    const lying = { ...drand, get: async () => forged };
    await expect(fetchKey(PUBLISHED_AT, lying)).rejects.toThrow();
  });
});
