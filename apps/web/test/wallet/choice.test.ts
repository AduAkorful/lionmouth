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

  it("ignores one that isn't stored as it should be", async () => {
    const page = await openPage();
    const { address } = await page.makeTestWallet("Ama");
    const [entry] = JSON.parse(page.local.getItem("lionmouth.test-wallets")!) as object[];
    for (const broken of [[{ ...entry, secret: 7 }], [null], ["Ama"], {}]) {
      page.local.setItem("lionmouth.test-wallets", JSON.stringify(broken));
      const next = await openPage(page);
      expect(next.testWallets()).toEqual([]);
      expect(() => next.useTestWallet(address)).toThrow(RangeError);
    }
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
