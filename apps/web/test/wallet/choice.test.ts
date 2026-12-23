import { accountKey, hasSigned, quantumSafePair } from "@lionmouth/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fund } from "../../src/wallet/account.ts";
import { blockedStorage, openPage, storage } from "./browser.ts";
import { unsigned } from "./transaction.ts";

vi.mock("../../src/wallet/account.ts", () => ({ fund: vi.fn() }));

const SENTENCE = "I approve payment 17 from Studio money.";

beforeEach(() => {
  vi.mocked(fund).mockReset().mockResolvedValue();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("test wallets", () => {
  it("makes one with test money, switches to it and signs with it", async () => {
    const { makeTestWallet, testWallets, current } = await openPage();
    const wallet = await makeTestWallet("Ama");

    expect(wallet).toMatchObject({ kind: "test", label: "Test wallet", name: "Ama" });
    expect(fund).toHaveBeenCalledWith(wallet.address);
    expect(current()).toBe(wallet);
    expect(testWallets()).toEqual([{ name: "Ama", address: wallet.address }]);

    const key = Keypair.fromPublicKey(wallet.address);
    expect(key.verifyMessage(SENTENCE, await wallet.signMessage(SENTENCE))).toBe(true);
    const xdr = unsigned(key);
    expect(await wallet.signTransaction(xdr)).not.toBe(xdr);
  });

  it("keeps nothing when Friendbot doesn't answer", async () => {
    vi.mocked(fund).mockRejectedValue(new Error("closed"));
    const { makeTestWallet, testWallets, current } = await openPage();
    await expect(makeTestWallet("Ama")).rejects.toThrow("closed");
    expect(testWallets()).toEqual([]);
    expect(current()).toBeNull();
  });

  it("can play several signers, and each one comes back after a reload", async () => {
    const page = await openPage();
    const ama = await page.makeTestWallet("Ama");
    const kofi = await page.makeTestWallet("Kofi");
    expect(page.current()).toBe(kofi);
    expect(page.useTestWallet(ama.address)).toBe(ama);

    const next = await openPage(page);
    expect(next.current()).toMatchObject({ name: "Ama", address: ama.address });
    const xdr = unsigned(Keypair.fromPublicKey(kofi.address));
    const signed = await next.useTestWallet(kofi.address).signTransaction(xdr);
    expect(signed).not.toBe(xdr);
  });

  it("can't sign any more once it is removed", async () => {
    const page = await openPage();
    const wallet = await page.makeTestWallet("Ama");
    page.removeTestWallet(wallet.address);

    expect(page.current()).toBeNull();
    expect(page.testWallets()).toEqual([]);
    expect(JSON.stringify(page.local.getItem("lionmouth.test-wallets"))).not.toMatch(
      /S[A-Z2-7]{55}/,
    );
    await expect(wallet.signMessage(SENTENCE)).rejects.toMatchObject({ code: "failed" });
    expect(() => page.useTestWallet(wallet.address)).toThrow(RangeError);
  });

  it("never shows a key to the console or on the wallet", async () => {
    const calls = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
      vi.spyOn(console, name),
    );
    const page = await openPage();
    const wallet = await page.makeTestWallet("Ama");
    await wallet.signMessage(SENTENCE);
    expect(JSON.stringify(wallet)).not.toMatch(/S[A-Z2-7]{55}/);
    for (const call of calls) expect(call).not.toHaveBeenCalled();
  });
});

describe("a test wallet with a quantum-safe key", () => {
  it("signs answers with that key, and transactions with its ordinary one", async () => {
    const { makeTestWallet, signerFor } = await openPage();
    const wallet = await makeTestWallet("Esi", true);
    const key = await wallet.quantumSafe!.key();
    expect(key.tag).toBe("MlDsa65");

    const signature = await (await signerFor(wallet, key))(SENTENCE);
    expect(signature.tag).toBe("MlDsa65");
    expect(hasSigned(key, SENTENCE, signature)).toBe(true);
    expect(hasSigned(key, SENTENCE.replace("17", "18"), signature)).toBe(false);

    const xdr = unsigned(Keypair.fromPublicKey(wallet.address));
    expect(await wallet.signTransaction(xdr)).not.toBe(xdr);
  });

  it("still signs with its ordinary key for a vault that knows it by that", async () => {
    const { makeTestWallet, signerFor } = await openPage();
    const wallet = await makeTestWallet("Esi", true);
    const key = accountKey(wallet.address);
    const signature = await (await signerFor(wallet, key))(SENTENCE);
    expect(signature.tag).toBe("Ed25519");
    expect(hasSigned(key, SENTENCE, signature)).toBe(true);
  });

  it("has the same key after a reload, and another than anyone else's", async () => {
    const page = await openPage();
    const esi = await page.makeTestWallet("Esi", true);
    const yaw = await page.makeTestWallet("Yaw", true);
    const key = await esi.quantumSafe!.key();
    expect(await yaw.quantumSafe!.key()).not.toEqual(key);

    const next = await openPage(page);
    const again = next.useTestWallet(esi.address);
    expect(await again.quantumSafe!.key()).toEqual(key);
    const signature = await again.quantumSafe!.sign(SENTENCE);
    expect(hasSigned(key, SENTENCE, signature)).toBe(true);
  });

  it("is refused before it signs anything if the vault knows another key", async () => {
    const { makeTestWallet, signerFor } = await openPage();
    const other = quantumSafePair(new Uint8Array(32)).key;
    for (const quantumSafe of [true, false]) {
      const wallet = await makeTestWallet("Esi", quantumSafe);
      const sign = vi.spyOn(wallet, "signMessage");
      await expect(signerFor(wallet, other)).rejects.toThrow(/quantum-safe key that this wallet/);
      expect(sign).not.toHaveBeenCalled();
    }
  });

  it("can't sign any more once it is removed, and leaves nothing behind", async () => {
    const page = await openPage();
    const wallet = await page.makeTestWallet("Esi", true);
    const seed = /[0-9a-f]{64}/.exec(page.local.getItem("lionmouth.test-wallets")!)![0];
    expect(JSON.stringify(wallet)).not.toContain(seed);

    page.removeTestWallet(wallet.address);
    expect(page.local.getItem("lionmouth.test-wallets")).not.toContain(seed);
    await expect(wallet.quantumSafe!.sign(SENTENCE)).rejects.toMatchObject({ code: "failed" });
  });

  it.each(["", "00", "zz".repeat(32), 7])("ignores one whose key is stored as %j", async (seed) => {
    const page = await openPage();
    const { address } = await page.makeTestWallet("Esi", true);
    const [entry] = JSON.parse(page.local.getItem("lionmouth.test-wallets")!) as object[];
    page.local.setItem("lionmouth.test-wallets", JSON.stringify([{ ...entry, seed }]));
    const next = await openPage(page);
    expect(next.testWallets()).toEqual([]);
    expect(() => next.useTestWallet(address)).toThrow(RangeError);
  });
});

describe("the choice of wallet", () => {
  it("is each tab's own, and a new tab starts with the latest", async () => {
    const local = storage();
    const first = await openPage({ local });
    const ama = await first.makeTestWallet("Ama");
    const second = await openPage({ local });
    expect(second.current()?.address).toBe(ama.address);

    const kofi = await second.makeTestWallet("Kofi");
    expect(second.current()?.address).toBe(kofi.address);
    expect((await openPage(first)).current()?.address).toBe(ama.address);
  });

  it("is gone after disconnecting, but the test wallet stays", async () => {
    const page = await openPage();
    await page.makeTestWallet("Ama");
    page.disconnect();
    expect(page.current()).toBeNull();
    const next = await openPage(page);
    expect(next.current()).toBeNull();
    expect(next.testWallets()).toHaveLength(1);
  });

  it("tells whoever follows it, until they stop", async () => {
    const page = await openPage();
    const listener = vi.fn();
    const stop = page.subscribe(listener);
    const { address } = await page.makeTestWallet("Ama");
    expect(listener).toHaveBeenCalledTimes(1);
    page.disconnect();
    page.useTestWallet(address);
    page.window.dispatchEvent(new Event("storage"));
    expect(listener).toHaveBeenCalledTimes(4);

    stop();
    page.disconnect();
    page.window.dispatchEvent(new Event("storage"));
    expect(listener).toHaveBeenCalledTimes(4);
  });
});

describe("when storage doesn't work", () => {
  it("keeps the wallet until the page is closed", async () => {
    const blocked = { local: blockedStorage(), session: blockedStorage() };
    const page = await openPage(blocked);
    expect(page.current()).toBeNull();
    const wallet = await page.makeTestWallet("Ama");
    expect(page.current()).toBe(wallet);
    await expect(wallet.signMessage(SENTENCE)).resolves.toHaveLength(64);
    page.disconnect();
    expect(page.current()).toBeNull();
  });

  it.each([
    "",
    "{",
    "null",
    "7",
    "[null, 7, {}]",
    '{"kind":"test"}',
    '{"kind":"test","address":7}',
  ])("starts empty when it holds %j", async (text) => {
    const kept = { "lionmouth.wallet": text, "lionmouth.test-wallets": text };
    const page = await openPage({ local: storage(kept), session: storage(kept) });
    expect(page.current()).toBeNull();
    expect(page.testWallets()).toEqual([]);
  });
});
