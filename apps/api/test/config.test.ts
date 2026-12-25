import { fileURLToPath } from "node:url";

import { VAULT_CODE } from "@lionmouth/shared";
import { describe, expect, it } from "vitest";

import { readConfig } from "../src/config.ts";

describe("readConfig", () => {
  it("works without any settings", () => {
    expect(readConfig({})).toEqual({
      PORT: 8787,
      DATABASE: "data/vaults.db",
      TURSO_DATABASE_URL: "",
      TURSO_AUTH_TOKEN: "",
      RPC_URL: "https://soroban-testnet.stellar.org",
      VAULT_CODE,
      MAX_FEE: 50_000_000_000n,
      WEB: fileURLToPath(new URL("../../web/dist", import.meta.url)),
      THIEF_VAULTS: 1,
      WALLETCONNECT_PROJECT_ID: "",
      WALLETCONNECT_RELAY: "wss://relay.walletconnect.org",
      CONTACT: "",
      VISITOR_HEADER: "",
    });
  });

  it("reads the highest fee in XLM", () => {
    expect(readConfig({ MAX_FEE: "0.1" }).MAX_FEE).toBe(1_000_000n);
    expect(readConfig({ MAX_FEE: "30" }).MAX_FEE).toBe(300_000_000n);
  });

  it("names WalletConnect's server as a page may connect to it, without a slash", () => {
    const { WALLETCONNECT_RELAY } = readConfig({ WALLETCONNECT_RELAY: "ws://127.0.0.1:4000/" });
    expect(WALLETCONNECT_RELAY).toBe("ws://127.0.0.1:4000");
  });

  it.each(["mailto:someone@lionmouth.example", "https://lionmouth.example"])(
    "takes %s as a contact",
    (contact) => expect(readConfig({ CONTACT: contact }).CONTACT).toBe(contact),
  );

  it.each([
    ["PORT", "http"],
    ["RPC_URL", "testnet"],
    ["VAULT_CODE", "abc"],
    ["MAX_FEE", "0"],
    ["MAX_FEE", "much"],
    ["MAX_FEE", "9001"],
    ["THIEF_VAULTS", "-1"],
    ["THIEF_VAULTS", "11"],
    ["WALLETCONNECT_PROJECT_ID", "my project"],
    ["WALLETCONNECT_RELAY", "https://relay.walletconnect.org"],
    ["CONTACT", "someone"],
    ["CONTACT", "http://lionmouth.example"],
    ["TURSO_DATABASE_URL", "lionmouth"],
  ])("refuses to start with %s set to %s", (name, value) => {
    expect(() => readConfig({ [name]: value })).toThrow("Wrong settings");
  });
});
