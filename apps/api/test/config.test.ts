import { fileURLToPath } from "node:url";

import { VAULT_RELEASES } from "@lionmouth/shared";
import { describe, expect, it } from "vitest";

import { readConfig } from "../src/config.ts";

describe("readConfig", () => {
  it("works without any settings", () => {
    expect(readConfig({})).toEqual({
      PORT: 8787,
      DATABASE: "data/vaults.db",
      RPC_URL: "https://soroban-testnet.stellar.org",
      VAULT_CODE: VAULT_RELEASES,
      MAX_FEE: 50_000_000_000n,
      WEB: fileURLToPath(new URL("../../web/dist", import.meta.url)),
      THIEF_VAULTS: 1,
      BEHIND_PROXY: false,
    });
  });

  it("reads the highest fee in XLM", () => {
    expect(readConfig({ MAX_FEE: "0.1" }).MAX_FEE).toBe(1_000_000n);
    expect(readConfig({ MAX_FEE: "30" }).MAX_FEE).toBe(300_000_000n);
  });

  it.each([
    ["PORT", "http"],
    ["RPC_URL", "testnet"],
    ["VAULT_CODE", "abc"],
    ["MAX_FEE", "0"],
    ["MAX_FEE", "much"],
    ["MAX_FEE", "9001"],
    ["THIEF_VAULTS", "-1"],
    ["THIEF_VAULTS", "11"],
  ])("refuses to start with %s set to %s", (name, value) => {
    expect(() => readConfig({ [name]: value })).toThrow("Wrong settings");
  });
});
