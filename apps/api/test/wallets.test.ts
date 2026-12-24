import { accountKey } from "@lionmouth/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { savedTerms } from "../src/vaults/store.ts";
import { startBackend, work } from "./backend.ts";
import {
  DAY,
  EVERYONE,
  FakeStellar,
  keys,
  OPENS_AT,
  pay,
  USDC,
  VAULT,
  WAIT,
  XLM,
} from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;
const ama = keys.Ama.publicKey();
const kofi = keys.Kofi.publicKey();
const esi = keys.Esi.publicKey();

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar();
  backend = startBackend(stellar);
});

const list = async (wallet = ama) => (await backend.vaults.ofWallet(wallet)).vaults;

/** A vault that Ama signs for, with two people nobody else knows. */
function addVault(name: string): string {
  const signers = [keys.Ama, Keypair.random(), Keypair.random()].map((key, i) => ({
    name: `Signer ${i}`,
    wallet: key.publicKey(),
    key: accountKey(key.publicKey()),
  }));
  const rules = { needed: 2, wait: 60n };
  return stellar.addVault({
    name,
    signers,
    rules,
    assets: [XLM],
    payees: [{ name: "Acme", wallet: VAULT }],
    contracts: [],
  });
}

/** The same, but set up here, where Ama took her seat. */
function setUp(name: string): string {
  const vault = addVault(name);
  const signers = ["Signer 0", "Signer 1", "Signer 2"].map((name) => ({ name, wallet: null }));
  const terms = { name, signers, needed: 2, wait: 60, assets: ["XLM"], payees: [], contracts: [] };
  const id = `setup of ${vault}`;
  backend.setupStore.add(id, terms, new Uint8Array(32), stellar.now_, stellar.now_ + 1);
  backend.setupStore.takeSeat(id, 0, ama, "00", null);
  backend.setupStore.finish(id, vault, stellar.now_);
  return vault;
}

describe("a wallet's vaults", () => {
  it("leaves out a look-alike vault that only names it, which still opens by its address", async () => {
    const fake = addVault("Studio money");
    expect((await backend.vaults.view(fake)).signers[0]!.wallet).toBe(ama);
    expect(await list()).toEqual([]);
    expect((await backend.vaults.view(fake)).name).toBe("Studio money");
  });

  it("doesn't read a look-alike vault again for a list it isn't in", async () => {
    await backend.vaults.view(addVault("Studio money"));
    stellar.now_ += 60;
    stellar.calls.standing = 0;
    await list();
    expect(stellar.calls.standing).toBe(0);
  });

  it("lists the vaults it took a seat in, newest first, and nobody else's", async () => {
    await backend.vaults.view(setUp("First"));
    stellar.now_ += 1;
    const second = setUp("Second");
    stellar.now_ += 1;
    await backend.vaults.view(setUp("Third"));
    // It's as old as it is, no matter when we first read it.
    await backend.vaults.view(second);

    expect((await list()).map(({ name }) => name)).toEqual(["Third", "Second", "First"]);
    const [other] = (await list())[0]!.signers.slice(1);
    expect(await list(other!.wallet)).toEqual([]);
    expect(await list(Keypair.random().publicKey())).toEqual([]);
  });

  it("lists a vault from elsewhere for each signer who has used it", async () => {
    const id = stellar.ask();
    await backend.vaults.view(VAULT);
    expect(await list()).toHaveLength(1);
    expect(await list(kofi)).toEqual([]);

    await stellar.sealAll(id, ["Kofi"]);
    await stellar.sealAll(id, ["Ama"]);
    await backend.vaults.refresh(VAULT);
    expect(await list(kofi)).toHaveLength(1);
    expect(await list(esi)).toEqual([]);
  });

  it("lists a vault for a signer who only stopped a payment, and shows all about it", async () => {
    const id = stellar.ask();
    stellar.questions.get(id)!.question.status = {
      tag: "Stopped",
      values: [pay(), esi],
    };
    await backend.vaults.view(VAULT);
    expect((await list(esi))[0]).toEqual({
      id: VAULT,
      name: "Studio money",
      needed: 2,
      signers: EVERYONE.map((name) => ({ name, wallet: keys[name].publicKey() })),
      assets: [{ ...USDC, decimals: 7, balance: "100000000000" }],
      toSign: 0,
      waiting: 0,
    });
  });

  it("counts what this wallet still has to answer, until answers close", async () => {
    await stellar.sealAll(stellar.ask(), ["Kofi"]);
    stellar.ask();
    await backend.vaults.view(VAULT);
    expect((await list())[0]!.toSign).toBe(2);
    expect((await list(kofi))[0]!.toSign).toBe(1);
    stellar.now_ = OPENS_AT - 31;
    expect((await list())[0]!.toSign).toBe(2);
    stellar.now_ = OPENS_AT - 30;
    expect((await list())[0]!.toSign).toBe(0);
  });

  it("counts payments that can still be stopped", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    await stellar.sealAll(id, ["Esi"], pay({ amount: 1n }));
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect((await list())[0]).toMatchObject({ toSign: 0, waiting: 1 });
    stellar.now_ = OPENS_AT + WAIT;
    await work(backend.runner);
    expect((await list())[0]!.waiting).toBe(0);
  });

  it("doesn't count a payment that ran out of time", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    await stellar.sealAll(id, ["Esi"], pay({ amount: 1n }));
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    stellar.now_ = OPENS_AT + WAIT + DAY - 1;
    expect((await list())[0]!.waiting).toBe(1);
    stellar.now_ += 1;
    expect((await list())[0]!.waiting).toBe(0);
  });

  it("reads old copies again", async () => {
    stellar.ask();
    await backend.vaults.view(VAULT);
    stellar.balance = 5n;
    stellar.now_ += 15;
    expect((await list())[0]!.assets[0]!.balance).toBe("100000000000");
    stellar.now_ += 1;
    expect((await list())[0]!.assets[0]!.balance).toBe("5");
  });

  it("shows older copies when Stellar is down or slow", async () => {
    stellar.ask();
    await backend.vaults.view(VAULT);
    stellar.now_ += 60;
    stellar.readerDown = true;
    expect(await list()).toHaveLength(1);
    vi.spyOn(stellar, "standing").mockReturnValue(new Promise(() => {}));
    const started = Date.now();
    expect(await list()).toHaveLength(1);
    // The test backend waits for 50 milliseconds, not for ever.
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("reads only a few of hundreds of vaults at a time, and gets round to all of them", async () => {
    const terms = savedTerms(await stellar.terms());
    for (let i = 0; i < 300; i += 1) {
      const standing = await stellar.standing(VAULT, []);
      backend.store.save(setUp(`Vault ${i}`), terms, standing, [], stellar.now_);
    }
    stellar.now_ += 60;
    stellar.calls.standing = 0;
    expect(await list()).toHaveLength(300);
    expect(stellar.calls.standing).toBe(10);
    for (let i = 1; i < 30; i += 1) await list();
    expect(stellar.calls.standing).toBe(300);
    await list();
    expect(stellar.calls.standing).toBe(300);
  });
});
