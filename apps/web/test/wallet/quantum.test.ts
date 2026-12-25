import {
  accountKey,
  hasSigned,
  hybridKey,
  KEY_SENTENCE,
  quantumSafeKey,
  type Signature,
} from "@lionmouth/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fund } from "../../src/wallet/account.ts";
import type { Ask, Wallet } from "../../src/wallet/index.ts";
import { openPage } from "./browser.ts";

vi.mock("../../src/wallet/account.ts", () => ({ fund: vi.fn() }));

const SENTENCE = "I approve payment 17 from Studio money.";

beforeEach(() => {
  vi.mocked(fund).mockReset().mockResolvedValue();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Someone who signs whatever they are shown, and what they were shown. */
function willing(wallet: Wallet) {
  const shown: string[] = [];
  const ask: Ask = (words) => {
    shown.push(words);
    return wallet.signMessage(words);
  };
  return { ask, shown };
}

/** An outside wallet whose signatures are genuine. Each one is another one if it isn't steady. */
function outside(isSteady: boolean, sign: (words: string) => Uint8Array): Wallet {
  return {
    ...{ kind: "xbull", label: "xBull", isSteady, address: Keypair.random().publicKey() },
    signMessage: async (words) => sign(words),
    signTransaction: async (xdr) => xdr,
  };
}

describe("a wallet's quantum-safe key", () => {
  it("is made from its signature of the fixed sentence, which it only gives once", async () => {
    const page = await openPage();
    const esi = await page.makeTestWallet("Esi");
    const { ask, shown } = willing(esi);
    expect(page.madeKey(esi.address)).toBeNull();

    const key = await page.quantumSafeKeyOf(esi, ask, true);
    expect(shown).toEqual([KEY_SENTENCE]);
    const same = quantumSafeKey(await esi.signMessage(KEY_SENTENCE));
    expect(key.fingerprint).toEqual(same.fingerprint);
    expect(await page.quantumSafeKeyOf(esi, ask, true)).toBe(key);
    expect(page.madeKey(esi.address)).toBe(key);
    expect(shown).toHaveLength(1);
  });

  it("is the same one after a reload, and another than anyone else's", async () => {
    const page = await openPage();
    const esi = await page.makeTestWallet("Esi");
    const yaw = await page.makeTestWallet("Yaw");
    const key = await page.quantumSafeKeyOf(esi, willing(esi).ask, true);
    const other = await page.quantumSafeKeyOf(yaw, willing(yaw).ask, true);
    expect(other.fingerprint).not.toEqual(key.fingerprint);

    const next = await openPage(page);
    expect(next.madeKey(esi.address)).toBeNull();
    const again = next.useTestWallet(esi.address);
    const { fingerprint } = await next.quantumSafeKeyOf(again, willing(again).ask, false);
    expect(fingerprint).toEqual(key.fingerprint);
  });

  it("is never written down, and is gone with its wallet", async () => {
    const page = await openPage();
    const esi = await page.makeTestWallet("Esi");
    const before = [page.local, page.session].map((storage) => JSON.stringify({ ...storage }));
    await page.quantumSafeKeyOf(esi, willing(esi).ask, true);
    const after = [page.local, page.session].map((storage) => JSON.stringify({ ...storage }));
    expect(after).toEqual(before);

    page.disconnect();
    expect(page.madeKey(esi.address)).toBeNull();
    page.useTestWallet(esi.address);
    await page.quantumSafeKeyOf(esi, willing(esi).ask, true);
    page.removeTestWallet(esi.address);
    expect(page.madeKey(esi.address)).toBeNull();
  });

  it("is asked for twice where we don't know how the wallet signs, but only for a new one", async () => {
    const key = Keypair.random();
    const wallet = outside(false, (words) => key.signMessage(words));
    for (const [isNew, times] of [
      [true, 2],
      [false, 1],
    ] as const) {
      const page = await openPage();
      const { ask, shown } = willing(wallet);
      await page.quantumSafeKeyOf(wallet, ask, isNew);
      expect(shown).toEqual(Array(times).fill(KEY_SENTENCE));
    }
  });

  it("is refused if the wallet signs the same words differently", async () => {
    let count = 0;
    const wallet = outside(false, () => new Uint8Array(64).fill(++count));
    const page = await openPage();
    await expect(page.quantumSafeKeyOf(wallet, willing(wallet).ask, true)).rejects.toThrow(
      /xBull signs the same words differently each time/,
    );
    expect(page.madeKey(wallet.address)).toBeNull();
  });

  it("isn't made if someone closes the window", async () => {
    const page = await openPage();
    const esi = await page.makeTestWallet("Esi");
    const closed: Ask = () => Promise.reject(new Error("closed"));
    await expect(page.quantumSafeKeyOf(esi, closed, true)).rejects.toThrow("closed");
    expect(page.madeKey(esi.address)).toBeNull();
  });
});

describe("signing an answer", () => {
  it("takes the wallet alone if that is how the multisig knows its owner", async () => {
    const page = await openPage();
    const esi = await page.makeTestWallet("Esi");
    const key = accountKey(esi.address);
    const { ask, shown } = willing(esi);
    const never: Ask = () => Promise.reject(new Error("asked for a key"));
    const signature = await page.signWith(esi, key, SENTENCE, never, ask);
    expect(shown).toEqual([SENTENCE]);
    expect(signature.tag).toBe("Ed25519");
    expect(hasSigned(key, SENTENCE, signature)).toBe(true);
  });

  it("takes both keys if it knows two, and makes the second one first", async () => {
    const page = await openPage();
    const esi = await page.makeTestWallet("Esi");
    const { fingerprint } = quantumSafeKey(await esi.signMessage(KEY_SENTENCE));
    const key = hybridKey(esi.address, fingerprint);
    const { ask, shown } = willing(esi);
    const sign = (): Promise<Signature> => page.signWith(esi, key, SENTENCE, ask, ask);
    const signature = await sign();
    expect(shown).toEqual([KEY_SENTENCE, SENTENCE]);
    expect(signature.tag).toBe("Hybrid");
    expect(hasSigned(key, SENTENCE, signature)).toBe(true);
    expect(hasSigned(key, SENTENCE.replace("17", "18"), signature)).toBe(false);

    await sign();
    expect(shown.slice(2)).toEqual([SENTENCE]);
  });

  it("stops before the answer if the wallet makes another key than the multisig knows", async () => {
    const page = await openPage();
    const esi = await page.makeTestWallet("Esi");
    const key = hybridKey(esi.address, new Uint8Array(32));
    const { ask, shown } = willing(esi);
    await expect(page.signWith(esi, key, SENTENCE, ask, ask)).rejects.toThrow(
      /another quantum-safe key than this wallet makes/,
    );
    expect(shown).toEqual([KEY_SENTENCE]);
  });
});
