import type { SetupView, VaultView } from "@lionmouth/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../src/data/api.ts";
import { learnTime, now } from "../src/data/time.ts";
import { contract, usdc } from "./stellar.ts";

const reply = (body: unknown, headers: Record<string, string> = {}) =>
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { headers }));
afterEach(() => {
  vi.unstubAllGlobals();
  learnTime(Date.now() / 1000);
});

const vault = (part: Partial<VaultView> = {}) =>
  ({
    id: contract(1),
    assets: [{ code: "USDC", token: usdc.token, decimals: 7, balance: "0" }],
    ...part,
  }) as VaultView;

describe("a vault the backend answers with", () => {
  it("is taken when it is the one that was asked for", async () => {
    reply(vault());
    await expect(api.vault(contract(1))).resolves.toEqual(vault());
  });

  it("is refused when it is another one", async () => {
    reply(vault({ id: contract(2) }));
    await expect(api.vault(contract(1))).rejects.toThrow(/different multisig/);
    reply({ transaction: "ab", vault: vault({ id: contract(2) }) });
    await expect(api.send(contract(1), { transaction: "" })).rejects.toThrow(/different multisig/);
  });

  it("is refused when its money isn't what it is called", async () => {
    const [asset] = vault().assets;
    for (const lie of [{ token: contract(9) }, { decimals: 8 }, { code: "USDT" }]) {
      reply(vault({ assets: [{ ...asset!, ...lie }] }));
      await expect(api.vault(contract(1))).rejects.toThrow(/isn't the real one/);
    }
  });
});

describe("a vault's records", () => {
  it("arrive as they were sent, or with the reason why they don't", async () => {
    vi.stubGlobal("fetch", async () => new Response("Request,Name\r\n1,Invoice 7\r\n"));
    await expect(api.records(contract(1))).resolves.toBe("Request,Name\r\n1,Invoice 7\r\n");
    const error = { code: "Unavailable", message: "Please try again in a minute." };
    vi.stubGlobal("fetch", async () => Response.json({ error }, { status: 503 }));
    await expect(api.records(contract(1))).rejects.toThrow(error.message);
  });
});

describe("an invite", () => {
  const wallet = () => Keypair.random().publicKey();
  const names = ["Ama", "Kofi", "Esi"];
  const setup = (part: Partial<SetupView> = {}): SetupView => ({
    id: "s",
    terms: {
      name: "Studio money",
      signers: names.map((name) => ({ name, wallet: null })),
      needed: 2,
      wait: 86_400,
      assets: ["USDC"],
      payees: [{ name: "Acme", wallet: wallet() }],
      contracts: [{ name: "Pool", address: contract(3) }],
    },
    seats: names.map((name) => ({ name, wallet: null, signature: null, quantumSafe: null })),
    vault: null,
    creating: false,
    createdAt: 0,
    expiresAt: 0,
    ...part,
  });
  const { terms, seats } = setup();

  it("is shown when its seats are the ones in the terms", async () => {
    const good = setup();
    reply(good);
    await expect(api.setup("s")).resolves.toEqual(good);
  });

  it.each<[string, Partial<SetupView>]>([
    ["belongs to another vault", { id: "t" }],
    ["has its seats in another order", { seats: [...seats].reverse() }],
    ["leaves a signer out", { seats: seats.slice(1) }],
    [
      "has a name that would forge the sentence",
      { terms: { ...terms, name: "A as Ama. Money\n" } },
    ],
    [
      "gives a kept seat to someone else",
      {
        terms: { ...terms, signers: names.map((name) => ({ name, wallet: wallet() })) },
        seats: names.map((name) => ({
          name,
          wallet: wallet(),
          signature: null,
          quantumSafe: null,
        })),
      },
    ],
  ])("isn't shown when it %s", async (_, part) => {
    reply(setup(part));
    await expect(api.setup("s")).rejects.toThrow(/broken/);
  });
});

describe("a wrong clock", () => {
  it("is put right by what the server says, but not for a second or two", async () => {
    const real = Math.floor(Date.now() / 1000);
    reply(vault(), { Date: new Date((real - 7_200) * 1000).toUTCString() });
    await api.vault(contract(1));
    expect(Math.abs(now() - (real - 7_200))).toBeLessThanOrEqual(1);
    reply(vault(), { Date: new Date((real - 2) * 1000).toUTCString() });
    await api.vault(contract(1));
    expect(Math.abs(now() - real)).toBeLessThanOrEqual(1);
  });

  it("isn't seen in a reply that only waited for the app to start", async () => {
    vi.resetModules();
    const [{ api }, { now }] = await Promise.all([
      import("../src/data/api.ts"),
      import("../src/data/time.ts"),
    ]);
    const real = Math.floor(Date.now() / 1000);
    const waited = { name: `https://x.test/api/vaults/${contract(1)}`, responseEnd: 0 };
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([waited as never]);
    vi.spyOn(performance, "now").mockReturnValue(20_000);
    const old = { Date: new Date((real - 20) * 1000).toUTCString() };
    reply(vault(), old);
    await api.vault(contract(1));
    expect(Math.abs(now() - real)).toBeLessThanOrEqual(1);
    // Only the first reply can have waited. From then on the difference is the clock's.
    await api.vault(contract(1));
    expect(Math.abs(now() - (real - 20))).toBeLessThanOrEqual(1);
    vi.restoreAllMocks();
  });
});
