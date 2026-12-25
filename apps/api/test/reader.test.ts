import { Address, xdr } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  let reader: StellarReader;
  beforeEach(() => {
    getContractInstance.mockReset();
    reader = new StellarReader({ server: { getContractInstance } } as unknown as Network, RELEASED);
  });

  it("knows a vault by its code, and looks only once because that can't change", async () => {
    getContractInstance.mockResolvedValueOnce(instance("contractExecutableWasm"));
    for (let i = 0; i < 2; i += 1) await reader.check(VAULT);
    expect(getContractInstance.mock.calls).toEqual([[VAULT]]);
  });

  it("reads the terms, and says they are only as new as their oldest part", async () => {
    const network = {
      vault: () => ({ settings: answer("settings", 9), payees: answer("payees", 8) }),
    };
    const reader = new StellarReader(network as unknown as Network, RELEASED);
    expect(await reader.terms(VAULT)).toEqual({
      settings: "settings",
      payees: "payees",
      ledger: 8,
    });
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
    const reader = new StellarReader(network as unknown as Network, RELEASED);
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
    const reader = new StellarReader(network as unknown as Network, RELEASED);
    expect(await reader.question(VAULT, 1, ["Ama", "Kofi"])).toEqual({
      question,
      seals: new Map([["Kofi", seal]]),
      ledger: 98,
    });
  });

  describe("reads when the signers last changed", () => {
    const entry = (storage: xdr.ScMapEntry[] | null) => ({
      latestLedger: 7,
      entries: [
        {
          val: xdr.LedgerEntryData.contractData(
            new xdr.ContractDataEntry({
              ext: xdr.ExtensionPoint.v0(),
              contract: new Address(VAULT).toScAddress(),
              key: xdr.ScVal.scvLedgerKeyContractInstance(),
              durability: xdr.ContractDataDurability.persistent,
              val: xdr.ScVal.scvContractInstance(
                new xdr.ScContractInstance({
                  executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32)),
                  storage,
                }),
              ),
            }),
          ),
        },
      ],
    });
    const kept = (name: string, value: number) =>
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name)]),
        val: xdr.ScVal.scvU32(value),
      });
    const readFrom = (found: unknown) =>
      new StellarReader(
        { server: { getLedgerEntries: async () => found } } as unknown as Network,
        RELEASED,
      ).lastChange(VAULT);

    it.each([
      ["from the vault's own notes", [kept("Latest", 9), kept("CalledOff", 5)], 5],
      ["as never, if it has none", [kept("Latest", 9)], 0],
      ["as never, if it has nothing", null, 0],
    ])("%s", async (_, storage, question) => {
      expect(await readFrom(entry(storage))).toEqual({ question, ledger: 7 });
    });

    it("and refuses an address with nothing at it", async () => {
      await expect(readFrom({ latestLedger: 7, entries: [] })).rejects.toThrow(NotAVault);
    });
  });
});
