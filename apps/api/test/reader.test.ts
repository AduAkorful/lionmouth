import { describe, expect, it, vi } from "vitest";

import { NotAVault } from "../src/errors.ts";
import type { Network } from "../src/stellar/network.ts";
import { StellarReader } from "../src/stellar/reader.ts";
import { USDC, VAULT, XLM } from "./stellar.ts";

const RELEASED = "ab".repeat(32);
const instance = (type: string, hash = RELEASED) => ({
  executable: { type, wasmHash: { value: Buffer.from(hash, "hex") } },
});

const answer = (result: unknown, latestLedger: number) => async () => ({
  result,
  simulation: { latestLedger },
});

describe("StellarReader", () => {
  const getContractInstance = vi.fn();
  const reader = new StellarReader({ server: { getContractInstance } } as unknown as Network, [
    "cd".repeat(32),
    RELEASED,
  ]);

  it("knows a vault by its code", async () => {
    getContractInstance.mockResolvedValueOnce(instance("contractExecutableWasm"));
    await reader.check(VAULT);
    expect(getContractInstance).toHaveBeenCalledWith(VAULT);
  });

  it("refuses code we didn't release, a token, and an address with nothing at it", async () => {
    getContractInstance
      .mockResolvedValueOnce(instance("contractExecutableWasm", "ef".repeat(32)))
      .mockResolvedValueOnce(instance("contractExecutableStellarAsset"))
      .mockRejectedValueOnce({ code: 404, message: "Contract not found" });
    for (let i = 0; i < 3; i += 1) await expect(reader.check(VAULT)).rejects.toThrow(NotAVault);
  });

  it("doesn't take silence for an answer", async () => {
    getContractInstance.mockRejectedValueOnce(new Error("fetch failed"));
    await expect(reader.check(VAULT)).rejects.toThrow("fetch failed");
  });

  it("shows a vault even if one of its tokens gives no balance", async () => {
    const network = {
      vault: () => ({ latest: answer(3, 100) }),
      balance: async (token: string) => {
        if (token === USDC.token) throw new Error("balance didn't answer");
        return { balance: 5n, ledger: 99 };
      },
    };
    const reader = new StellarReader(network as unknown as Network, []);
    // Only as new as its oldest part.
    expect(await reader.standing(VAULT, [USDC.token, XLM.token])).toEqual({
      latest: 3,
      balances: [null, 5n],
      ledger: 99,
    });
  });

  it("knows whose answers it read, and from which ledger", async () => {
    const question = { id: 1 };
    const seal = { hash: new Uint8Array(32) };
    const network = {
      vault: () => ({
        question: answer({ unwrap: () => question }, 100),
        sealed: async ({ signer }: { signer: string }) =>
          signer === "Kofi" ? answer(seal, 98)() : answer(undefined, 101)(),
      }),
    };
    const reader = new StellarReader(network as unknown as Network, []);
    expect(await reader.question(VAULT, 1, ["Ama", "Kofi"])).toEqual({
      question,
      seals: new Map([["Kofi", seal]]),
      ledger: 98,
    });
  });
});
