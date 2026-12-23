import { ASSETS } from "@lionmouth/shared";
import { Keypair, rpc, StrKey } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canReceive, fund, readAccount } from "../../src/wallet/account.ts";

const address = Keypair.random().publicKey();
const contract = StrKey.encodeContract(new Uint8Array(32).fill(7));

const account = (balance: bigint, more: object = {}) => ({
  val: {
    type: "account",
    value: { balance, numSubEntries: 0, ext: { type: "v0" }, ...more },
  },
});
const trustline = (balance: bigint, flags = 1) => ({
  val: { type: "trustline", value: { balance, flags } },
});
/** What Stellar finds in its ledger. It leaves out whatever doesn't exist. */
const ledger = (...entries: object[]) =>
  vi
    .spyOn(rpc.Server.prototype, "getLedgerEntries")
    .mockResolvedValue({ entries, latestLedger: 1 } as never);
const friendbot = (status: number) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status })),
  );

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("reading an account", () => {
  it.each([
    ["one that doesn't exist", [], { exists: false, xlm: 0n, xlmToSend: 0n, usdc: null }],
    ["one without USDC", [account(5n)], { exists: true, xlm: 5n, xlmToSend: 0n, usdc: null }],
    [
      "one with USDC",
      [trustline(0n), account(50_000_000n, { numSubEntries: 1 })],
      { exists: true, xlm: 50_000_000n, xlmToSend: 35_000_000n, usdc: 0n },
    ],
    [
      "one that pays the reserve of others, and has XLM on offer",
      [
        account(100_000_000n, {
          ext: {
            type: "v1",
            v1: {
              liabilities: { selling: 7n },
              ext: { type: "v2", v2: { numSponsoring: 3, numSponsored: 1 } },
            },
          },
        }),
      ],
      { exists: true, xlm: 100_000_000n, xlmToSend: 79_999_993n, usdc: null },
    ],
  ])("reads %s", async (_, entries, holds) => {
    ledger(...entries);
    expect(await readAccount(address)).toEqual(holds);
  });

  it("doesn't mistake a lost connection for an empty account", async () => {
    vi.spyOn(rpc.Server.prototype, "getLedgerEntries").mockRejectedValue(new Error("offline"));
    await expect(readAccount(address)).rejects.toMatchObject({
      code: "failed",
      message: expect.stringContaining("can't be reached"),
    });
  });
});

describe("whether a payee can receive", () => {
  it.each([
    ["XLM", "nobody", [], "unused"],
    ["XLM", "an account", [account(5n)], "yes"],
    ["USDC", "an account that doesn't accept it", [account(5n)], "no"],
    ["USDC", "nobody", [], "no"],
    ["USDC", "an account that does", [account(5n), trustline(0n)], "yes"],
    ["USDC", "an account its issuer has stopped", [account(5n), trustline(0n, 0)], "no"],
  ])("%s to %s", async (code, _, entries, answer) => {
    ledger(...entries);
    expect(await canReceive(address, code)).toBe(answer);
  });

  it("lets a contract receive anything, and nonsense nothing, without asking Stellar", async () => {
    const asked = ledger();
    for (const { code } of ASSETS) {
      expect(await canReceive(contract, code)).toBe("yes");
      expect(await canReceive("GABC", code)).toBe("no");
    }
    await expect(canReceive(address, "DOGE")).rejects.toThrow(RangeError);
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("asking for test XLM", () => {
  it("waits until the account can be seen", async () => {
    vi.useFakeTimers();
    friendbot(200);
    const seen = ledger().mockResolvedValueOnce({ entries: [], latestLedger: 1 });
    seen.mockResolvedValueOnce({ entries: [], latestLedger: 1 });
    seen.mockResolvedValue({ entries: [account(5n)], latestLedger: 2 } as never);
    const funded = fund(address);
    await vi.runAllTimersAsync();
    await funded;
    expect(seen).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it("is happy with an account that already has it", async () => {
    friendbot(400);
    ledger(account(5n));
    await expect(fund(address)).resolves.toBeUndefined();
  });

  it.each([400, 429, 503])("says so when Friendbot answers %i to a new account", async (status) => {
    friendbot(status);
    ledger();
    await expect(fund(address)).rejects.toMatchObject({
      code: "failed",
      message: expect.stringContaining("Wait a minute"),
    });
  });

  it("says so when Friendbot can't be reached", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    ledger();
    await expect(fund(address)).rejects.toMatchObject({
      code: "failed",
      message: expect.stringContaining("Check your connection"),
    });
  });
});
