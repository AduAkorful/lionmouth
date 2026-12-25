import { StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import {
  accountKey,
  type ActionView,
  type Change,
  flawInAction,
  flawInAnswer,
  hybridKey,
  readAction,
  type Settings,
  type Signer,
  type Terms,
  viewAction,
} from "../src/index.js";

const wallet = (fill: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(fill));
const contract = (fill: number) => StrKey.encodeContract(new Uint8Array(32).fill(fill));
const signer = (name: string, fill: number): Signer => ({
  name,
  wallet: wallet(fill),
  key: accountKey(wallet(fill)),
});
const VAULT = contract(7);
const team = (count: number): Signer[] =>
  Array.from({ length: count }, (_, i) => signer(`Signer ${i}`, 100 + i));

const settings: Settings = {
  name: "Studio money",
  signers: [signer("Ama", 1), signer("Kofi", 2), signer("Esi", 3)],
  rules: { needed: 2, wait: 86_400n },
  assets: [],
  contracts: [{ name: "Pool", address: contract(8) }],
};
const terms: Terms = {
  vault: VAULT,
  settings,
  payees: [{ name: "Acme", wallet: wallet(9) }],
};
const flaw = (change: Change, change_: Partial<Terms> = {}) =>
  flawInAction({ ...terms, ...change_ }, { tag: "Change", values: [change] });
const withSigners = (signers: Signer[], needed = 2) => ({
  settings: { ...settings, signers, rules: { needed, wait: 60n } },
});

const addPayee = (name: string, wallet: string): Change => ({
  tag: "AddPayee",
  values: [{ name, wallet }],
});
const addContract = (name: string, address: string): Change => ({
  tag: "AddContract",
  values: [{ name, address }],
});
const addSigner = (added: Signer, needed: number): Change => ({
  tag: "AddSigner",
  values: [added, needed],
});
const replace = (name: string, by: Signer): Change => ({
  tag: "ReplaceSigner",
  values: [name, by],
});
const yaw = signer("Yaw", 4);

describe("a change nobody should ask for", () => {
  it.each<[string, Change, string]>([
    ["a name with a comma", addPayee("Kwik, Print", wallet(5)), "can't be used"],
    ["a payee's name again", addPayee("ACME", wallet(5)), "Acme is on"],
    ["a contract's name for a payee", addPayee("pool", wallet(5)), "Pool is on"],
    ["a payee's address again", addPayee("Acme 2", wallet(9)), "Acme's address"],
    ["paying the vault itself", addPayee("Us", VAULT), "this multisig"],
    ["half an address", addPayee("Kwik Print", wallet(5).slice(0, 30)), "a Stellar address"],
    ["a person as a contract", addContract("Kwik Print", wallet(5)), "a contract's address"],
    ["a contract twice", addContract("Pool 2", contract(8)), "Pool's address"],
    ["calling the vault itself", addContract("Us", VAULT), "this multisig"],
    ["removing a stranger", { tag: "RemovePayee", values: ["acme"] }, "doesn't know"],
    ["removing no contract", { tag: "RemoveContract", values: ["Acme"] }, "isn't a contract"],
    ["too few answers for four", addSigner(yaw, 2), "3 signatures are needed"],
    ["too many answers for four", addSigner(yaw, 4), "3 signatures are needed"],
    ["a signer's name again", addSigner(signer("KOFI", 4), 3), "called Kofi"],
    ["a signer's wallet again", addSigner(signer("Yaw", 2), 3), "Kofi's"],
    ["a signer's key again", addSigner({ ...yaw, key: accountKey(wallet(2)) }, 3), "Kofi's"],
    ["a contract as a signer", addSigner({ ...yaw, wallet: contract(4) }, 3), "a wallet"],
    ["leaving two signers", { tag: "RemoveSigner", values: ["Kofi", 2] }, "only be replaced"],
    ["replacing a stranger", replace("Yaw", yaw), "isn't a signer"],
    ["replacing with the same", replace("Kofi", signer("Kofi", 2)), "that wallet already"],
    ["replacing with a colleague", replace("Kofi", signer("Kofi", 1)), "Ama's"],
  ])("%s", (_, change, reason) => {
    expect(flaw(change)).toContain(reason);
    // The vault wouldn't refuse the answer for it, so neither may the one who opens it.
    expect(flawInAnswer(terms, { tag: "Change", values: [change] })).toBeNull();
  });

  it("half of someone else's key", () => {
    const half = new Uint8Array(32).fill(5);
    const kofi = { ...signer("Kofi", 2), key: hybridKey(wallet(2), half) };
    const signers = [signer("Ama", 1), kofi, signer("Esi", 3)];
    const add = (ordinary: number, quantumSafe: number) => {
      const key = hybridKey(wallet(ordinary), new Uint8Array(32).fill(quantumSafe));
      return flaw(addSigner({ ...yaw, key }, 3), withSigners(signers));
    };
    expect(add(2, 6)).toContain("Kofi's");
    expect(add(4, 5)).toContain("Kofi's");
    expect(add(1, 6)).toContain("Ama's");
    expect(add(4, 6)).toBeNull();
    expect(flaw(replace("Kofi", kofi), withSigners(signers))).toContain("that wallet already");
  });

  it("one more than fits", () => {
    const payees = Array.from({ length: 50 }, (_, i) => ({
      name: `P ${i}`,
      wallet: wallet(50 + i),
    }));
    expect(flaw(addPayee("Kwik Print", wallet(5)), { payees })).toContain("up to 50 payees");
    expect(flaw(addSigner(yaw, 9), withSigners(team(15), 8))).toContain("up to 15 signers");
    expect(flaw(replace("Signer 3", yaw), withSigners(team(15), 8))).toBeNull();
  });
});

it.each<[string, Change, Partial<Terms>?]>([
  ["a person", addPayee("Kwik Print", wallet(5))],
  ["a contract as a payee", addPayee("Till", contract(5))],
  ["paying a contract that can also be called", addPayee("Pool till", contract(8))],
  ["a contract", addContract("Pool 2", contract(5))],
  ["removing a payee", { tag: "RemovePayee", values: ["Acme"] }],
  ["removing a contract", { tag: "RemoveContract", values: ["Pool"] }],
  ["a fourth signer", addSigner(yaw, 3)],
  ["one signer fewer", { tag: "RemoveSigner", values: ["Signer 1", 2] }, withSigners(team(4), 3)],
  ["a new wallet for the same person", replace("Kofi", signer("Kofi", 4))],
  ["a new name for the same wallet", replace("Kofi", signer("Kofi Mensah", 2))],
  [
    "a quantum-safe key for the same wallet",
    replace("Kofi", {
      ...signer("Kofi", 2),
      key: hybridKey(wallet(2), new Uint8Array(32).fill(5)),
    }),
  ],
])("allows %s", (_, change, other) => {
  expect(flaw(change, other)).toBeNull();
});

describe("readAction", () => {
  const good = viewAction({ tag: "Change", values: [addSigner(yaw, 3)] });
  const key = { ordinary: "00".repeat(32), quantumSafe: null };
  const person = { name: "Yaw", wallet: wallet(4), key };
  const withKey = (change: object) => ({
    change: "add-signer",
    signer: { ...person, key: { ...key, ...change } },
    needed: 3,
  });
  it("reads a change back", () => {
    const quantumSafe = { ...yaw, key: hybridKey(wallet(4), new Uint8Array(32).fill(5)) };
    const other = viewAction({ tag: "Change", values: [addSigner(quantumSafe, 3)] });
    expect(viewAction(readAction(JSON.parse(JSON.stringify(other))))).toEqual(other);
    expect(() =>
      readAction({ kind: "change", ...withKey({}) } as unknown as ActionView),
    ).not.toThrow();
    expect(viewAction(readAction(JSON.parse(JSON.stringify(good))))).toEqual(good);
  });
  it.each<[string, object]>([
    ["no change", {}],
    ["an unknown change", { change: "set-wait", wait: 60 }],
    ["no name", { change: "remove-payee" }],
    ["an address that isn't one", { change: "add-payee", name: "A", address: "GABC" }],
    ["no signer", { change: "add-signer", needed: 3 }],
    ["part of an answer", { change: "add-signer", signer: person, needed: 2.5 }],
    ["fewer than no answers", { change: "remove-signer", name: "Yaw", needed: -1 }],
    ["more answers than fit", { change: "remove-signer", name: "Yaw", needed: 2 ** 32 }],
    ["a short key", withKey({ ordinary: "00" })],
    ["a short quantum-safe key", withKey({ quantumSafe: "00" })],
    ["a key that isn't text", withKey({ quantumSafe: 7 })],
    ["nothing about a quantum-safe key", withKey({ quantumSafe: undefined })],
  ])("refuses %s", (_, view) => {
    expect(() => readAction({ kind: "change", ...view } as unknown as ActionView)).toThrow();
  });
});
