import {
  accountKey,
  actionKey,
  type ActionView,
  EXAMPLE_POOL,
  type QuestionView,
  type VaultView,
  viewAction,
  viewKey,
} from "@lionmouth/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { peopleOf } from "../src/data/people.ts";
import { short } from "../src/data/words.ts";
import { demoQuestion } from "../src/landing/demo-question.ts";
import { deedOf, factsOf, happens, headlineOf, nounOf } from "../src/vault/action.ts";
import { isFlaw } from "../src/vault/answering.ts";
import { BLANK, type Changing, possible, readChange } from "../src/vault/change-answer.tsx";
import { endsPlace } from "../src/vault/change-words.ts";
import { outcomeOf } from "../src/vault/outcome.ts";
import { isAboutChange, tallyOf } from "../src/vault/tally.ts";
import { hereAt, hereFor } from "../src/vault/vault-context.tsx";
import { changedAt } from "../src/vault/words.ts";
import { acme, ama, contract, DAY, esi, kofi, NOW, pool, usdc } from "./stellar.ts";

const [kwik, yaw, abena] = [1, 2, 3].map(() => Keypair.random().publicKey()) as [
  string,
  string,
  string,
];
const signer = (name: string, wallet: string) => ({
  name,
  wallet,
  key: viewKey(accountKey(wallet)),
});
const vault: VaultView = {
  id: contract(1),
  name: "Studio money",
  needed: 2,
  wait: DAY,
  signers: [
    signer("Ama", ama.publicKey()),
    signer("Kofi", kofi.publicKey()),
    signer("Esi", esi.publicKey()),
  ],
  questions: [],
  assets: [{ code: "USDC", token: usdc.token, decimals: 7, balance: "0" }],
  payees: [{ name: "Acme", wallet: acme }],
  contracts: [{ name: "Pool", address: pool }],
};
const people = peopleOf(vault.signers, kofi.publicKey());
const DILITHIUM = "ab".repeat(32);

const changes = {
  addPayee: { kind: "change", change: "add-payee", name: "Kwik Print", address: kwik },
  removePayee: { kind: "change", change: "remove-payee", name: "Acme" },
  addContract: { kind: "change", change: "add-contract", name: "Swap", address: contract(7) },
  removeContract: { kind: "change", change: "remove-contract", name: "Pool" },
  addSigner: { kind: "change", change: "add-signer", signer: signer("Yaw", yaw), needed: 3 },
  removeSigner: { kind: "change", change: "remove-signer", name: "Esi", needed: 2 },
  replaceSigner: {
    kind: "change",
    change: "replace-signer",
    name: "Esi",
    signer: signer("Yaw", yaw),
  },
  newKeys: { kind: "change", change: "replace-signer", name: "Esi", signer: signer("Esi", yaw) },
} satisfies Record<string, ActionView>;
const { assets } = vault;

describe("the words of a change", () => {
  it.each([
    [changes.addPayee, "add Kwik Print to the payees", "Kwik Print was added to the payees"],
    [changes.removePayee, "remove Acme from the payees", "Acme was removed from the payees"],
    [changes.addContract, "add Swap to the contracts", "Swap was added to the contracts"],
    [
      changes.removeContract,
      "remove Pool from the contracts",
      "Pool was removed from the contracts",
    ],
    [changes.addSigner, "add Yaw as a signer", "Yaw was added as a signer"],
    [changes.removeSigner, "remove Esi as a signer", "Esi was removed as a signer"],
    [changes.replaceSigner, "replace Esi with Yaw", "Esi was replaced by Yaw"],
    [changes.newKeys, "give Esi new keys", "Esi was given new keys"],
  ])("say what it does and what it did", (change, act, done) => {
    expect(deedOf(change, assets)).toMatchObject({ act, done });
    expect(nounOf(change)).toBe("change");
    expect(happens(change).soon).toBe("The change is made");
  });

  it("show the whole address, which is what everyone has to check", () => {
    expect(factsOf(changes.addPayee, vault)).toEqual([
      { name: "Change", value: "Add a payee" },
      { name: "Name", value: "Kwik Print" },
      { name: "Address", value: kwik },
    ]);
    expect(factsOf(changes.addSigner, vault).at(-1)).toEqual({
      name: "Must match then",
      value: "3",
    });
  });

  it("show a key only where it isn't the wallet's own", () => {
    const own = factsOf(changes.replaceSigner, vault).map(({ name }) => name);
    expect(own).toEqual(["Change", "Who leaves", "Who joins", "Wallet"]);
    const plain = signer("Yaw", yaw);
    const withKey = (key: object) => ({
      ...changes.replaceSigner,
      signer: { ...plain, key: { ...plain.key, ...key } },
    });
    const quantumSafe = { name: "Quantum-safe key", value: DILITHIUM };
    expect(factsOf(withKey({ quantumSafe: DILITHIUM }), vault).slice(3)).toEqual([
      { name: "Wallet", value: yaw },
      quantumSafe,
    ]);
    const both = { ordinary: "ab".repeat(32), quantumSafe: DILITHIUM };
    expect(factsOf(withKey(both), vault).slice(4)).toEqual([
      { name: "Key", value: "ab".repeat(32) },
      quantumSafe,
    ]);
  });

  it("tell two addresses with the same name apart in a ring", () => {
    expect(headlineOf(changes.addPayee, vault)).toEqual({
      large: "Kwik Print",
      small: ["added to the payees", short(kwik)],
    });
    expect(headlineOf({ ...changes.addPayee, name: "Accra Water Company" }, vault)).toEqual({
      large: "Added",
      small: ["Accra Water Company", "to the payees", short(kwik)],
    });
  });

  it("say in a ring which key a signer gets", () => {
    const { newKeys } = changes;
    const small = (one: ActionView) => headlineOf(one, vault).small;
    expect(small(newKeys)).toEqual(["given new keys", short(yaw)]);
    const withKey = (quantumSafe: string) => {
      const key = { ...newKeys.signer.key, quantumSafe };
      return { ...newKeys, signer: { ...newKeys.signer, key } };
    };
    const [mine, theirs] = [withKey("ab".repeat(32)), withKey("cd".repeat(32))];
    expect(small(mine)).toEqual(["given new keys", short("ab".repeat(32))]);
    expect(headlineOf(mine, vault, [mine, theirs])).toEqual({ large: "…abab", small: ["Esi"] });
  });

  it("put what the answers don't agree on first", () => {
    const largest = (...all: ActionView[]) => all.map((one) => headlineOf(one, vault, all).large);
    const end = (address: string) => `…${address.slice(-4)}`;
    const { addPayee, replaceSigner, removeSigner } = changes;
    const elsewhere = { ...addPayee, address: yaw };
    expect(largest(addPayee, addPayee, elsewhere)).toEqual([end(kwik), end(kwik), end(yaw)]);
    expect(headlineOf(elsewhere, vault, [addPayee, elsewhere])).toEqual({
      large: end(yaw),
      small: ["Kwik Print"],
    });
    expect(largest(addPayee, addPayee)).toEqual(["Kwik Print", "Kwik Print"]);
    expect(largest(addPayee, { ...addPayee, name: "Kwik" })).toEqual(["Kwik Print", "Kwik"]);
    expect(largest(addPayee, changes.removePayee)).toEqual(["Kwik Print", "Acme"]);
    expect(largest(removeSigner, { ...removeSigner, needed: 3 })).toEqual(["2", "3"]);
    const other = { ...replaceSigner, signer: signer("Abena", abena) };
    expect(largest(replaceSigner, other)).toEqual(["Yaw", "Abena"]);
    // A name is never cut like an address. The wallet says it then.
    const long = { ...replaceSigner, signer: signer("Accra Water Company", abena) };
    expect(largest(replaceSigner, long)).toEqual(["Yaw", end(abena)]);
  });

  it("know which changes take a signer's place away", () => {
    const ending = Object.values(changes).filter(endsPlace);
    expect(ending).toEqual([changes.removeSigner, changes.replaceSigner, changes.newKeys]);
  });
});

describe("the result of a change", () => {
  const tell = (status: QuestionView["status"], given: (ActionView | null)[], part = {}) => {
    const answers = given.flatMap((action, i) =>
      action ? [{ signer: people[i]!.wallet!, action }] : [],
    );
    const question = demoQuestion({
      status,
      answers,
      sealedBy: answers.map(({ signer }) => signer),
      waitsUntil: NOW + DAY,
      ...part,
    });
    return outcomeOf(vault, question, tallyOf(question, people), NOW, { stop: true });
  };
  const { addPayee: add, addSigner } = changes;

  it("waits even if everyone agrees, and says so", () => {
    const { title, says } = tell("waiting", [add, add, add], { action: add });
    expect(title).toMatch(/^Kwik Print will be added to the payees /);
    expect(says).toBe(
      "You, Ama and Esi signed the same answer. A change always waits a day, and any one signer can stop it.",
    );
    expect(tell("done", [add, add, add], { action: add }).says).not.toMatch(/at once/);
  });

  it("still says who differs, because that is what a signer has to look into", () => {
    const other = { ...add, address: abena };
    expect(tell("waiting", [add, add, other], { action: add }).says).toMatch(
      /, but Esi signed a different one\. A change always waits a day/,
    );
  });

  it("says why a request that was still open is called off", () => {
    const { title, says } = tell("called-off", [null, null, null]);
    expect(title).toBe("Called off, so nothing happened");
    expect(says).toMatch(/^The signers changed/);
  });

  it("is said to have been called off when something last happened to it", () => {
    const history = [{ kind: "sealed" as const, signer: "a", at: NOW - 5, transaction: "" }];
    const question = demoQuestion({ status: "called-off", opensAt: NOW, history });
    expect(changedAt(question)).toBe(NOW - 5);
    expect(changedAt({ ...question, history: [] })).toBe(NOW);
  });

  it("names a new signer", () => {
    expect(tell("done", [addSigner, addSigner, null], { action: addSigner }).title).toBe(
      "Yaw was added as a signer",
    );
  });
});

describe("filling in a change", () => {
  const read = (part: Partial<Changing>, of = vault) => readChange(of, { ...BLANK, ...part });
  const view = (part: Partial<Changing>, of = vault) => {
    const action = read(part, of);
    if (isFlaw(action)) throw new Error(action.says);
    return viewAction(action);
  };

  it.each<[Partial<Changing>, ActionView]>([
    [{ kind: "add-payee", name: " Kwik  Print ", address: ` ${kwik} ` }, changes.addPayee],
    [{ kind: "remove-payee", leaves: "Acme" }, changes.removePayee],
    [{ kind: "add-contract", name: "Swap", address: contract(7) }, changes.addContract],
    [{ kind: "remove-contract", leaves: "Pool" }, changes.removeContract],
    [{ kind: "add-signer", name: "Yaw", address: yaw, needed: 3 }, changes.addSigner],
    [{ kind: "replace-signer", leaves: "Esi", name: "Yaw", address: yaw }, changes.replaceSigner],
    [{ kind: "replace-signer", leaves: "Esi", name: "Esi", address: yaw }, changes.newKeys],
  ])("reads it", (typed, change) => {
    expect(actionKey(view(typed))).toBe(actionKey(change));
  });

  it("takes a quantum-safe key as it is copied", () => {
    const typed = { kind: "add-signer", name: "Yaw", address: yaw } as const;
    const change = view({ ...typed, quantumSafe: ` ${DILITHIUM.toUpperCase()} ` });
    expect(change).toMatchObject({ signer: { key: { quantumSafe: DILITHIUM } } });
    expect(read({ ...typed, quantumSafe: "ab" })).toMatchObject({ field: "change-key" });
  });

  it("gives a signer a quantum-safe key, and changes nothing else about them", () => {
    const typed = { kind: "new-key", leaves: "Esi", quantumSafe: DILITHIUM } as const;
    const { key, ...esi } = vault.signers[2]!;
    const safe = { ...esi, key: { ...key, quantumSafe: DILITHIUM } };
    const change = view(typed);
    expect(change).toEqual({
      kind: "change",
      change: "replace-signer",
      name: "Esi",
      signer: safe,
    });
    expect(read({ kind: "new-key", leaves: "Esi" })).toMatchObject({
      says: expect.stringContaining("isn't a quantum-safe key"),
    });
    expect(deedOf(change, assets)).toMatchObject({ act: "give Esi new keys" });
    expect(factsOf(change, vault)).toEqual([
      { name: "Change", value: "Give a signer new keys" },
      { name: "Name", value: "Esi" },
      { name: "Wallet", value: esi.wallet },
      { name: "Quantum-safe key", value: DILITHIUM },
    ]);

    const after = { ...vault, signers: [...vault.signers.slice(0, 2), safe] };
    expect(possible(after)).toContain("new-key");
    expect(read({ ...typed, leaves: "Ama" }, after)).toMatchObject({
      field: "change-key",
      says: expect.stringContaining("Esi's"),
    });
    const all = vault.signers.map((one) => ({ ...one, key: { ...one.key, quantumSafe: "ab" } }));
    expect(possible({ ...vault, signers: all })).not.toContain("new-key");
  });

  it.each<[string, Partial<Changing>, string]>([
    ["no change", {}, "change-kind"],
    ["nobody to remove", { kind: "remove-payee" }, "change-leaves"],
    ["nobody to give a key", { kind: "new-key", quantumSafe: DILITHIUM }, "change-leaves"],
    ["no key to give", { kind: "new-key", leaves: "Esi" }, "change-key"],
    ["no name", { kind: "add-payee", address: kwik }, "change-name"],
    ["no address", { kind: "add-payee", name: "Kwik Print" }, "change-address"],
    ["a name that is taken", { kind: "add-payee", name: "acme", address: kwik }, "change-name"],
    ["a contract's name", { kind: "add-payee", name: "Pool", address: kwik }, "change-name"],
    [
      "an address with a letter wrong",
      { kind: "add-payee", name: "Kwik Print", address: `${kwik.slice(0, -1)}!` },
      "change-address",
    ],
    [
      "an address that is on the list",
      { kind: "add-payee", name: "Kwik Print", address: acme },
      "change-address",
    ],
    [
      "a contract as a signer",
      { kind: "add-signer", name: "Yaw", address: EXAMPLE_POOL },
      "change-address",
    ],
    [
      "someone who signs already",
      { kind: "add-signer", name: "Yaw", address: ama.publicKey() },
      "change-address",
    ],
  ])("points at the field for %s", (_, typed, field) => {
    expect(read(typed)).toMatchObject({ field });
  });

  it("offers only what the vault can do as it is now", () => {
    expect(possible(vault)).toEqual([
      "add-payee",
      "remove-payee",
      "add-contract",
      "remove-contract",
      "add-signer",
      "replace-signer",
      "new-key",
    ]);
    const bare = {
      ...vault,
      payees: [],
      contracts: [],
      signers: [...vault.signers, signer("Yaw", yaw)],
    };
    expect(possible(bare)).toEqual([
      "add-payee",
      "add-contract",
      "add-signer",
      "replace-signer",
      "remove-signer",
      "new-key",
    ]);
  });

  it("keeps the number that has to match where the vault allows it", () => {
    const four = { ...vault, needed: 3, signers: [...vault.signers, signer("Yaw", yaw)] };
    expect(view({ kind: "remove-signer", leaves: "Yaw" }, four)).toMatchObject({ needed: 2 });
    expect(view({ kind: "add-signer", name: "Abena", address: abena }, four)).toMatchObject({
      needed: 3,
    });
    expect(view({ kind: "add-signer", name: "Yaw", address: yaw })).toMatchObject({ needed: 3 });
  });

  it("knows a request about the vault itself by its name", () => {
    expect(["Add Kwik Print", " replace Esi", "Remove Acme"].every(isAboutChange)).toBe(true);
    expect(["Address labels", "Invoice 7", "Addis trip"].some(isAboutChange)).toBe(false);
  });
});

describe("who a request belongs to", () => {
  const me = kofi.publicKey();
  const former = {
    needed: 2,
    signers: [
      { name: "Ama", wallet: ama.publicKey() },
      { name: "Kofi", wallet: me },
      { name: "Yaw", wallet: yaw },
    ],
  };
  const paid = { kind: "pay", payee: "Acme", asset: "USDC", amount: "1" } as const;
  const names = (question: QuestionView, wallet = me) =>
    hereAt(hereFor(vault, wallet), question).people.map(({ name }) => name);

  it("is whoever could answer it then", () => {
    expect(names(demoQuestion({ status: "done", action: paid, former }))).toEqual([
      "Ama",
      "Kofi",
      "Yaw",
    ]);
    expect(names(demoQuestion({ status: "done", action: paid }))).toEqual(["Ama", "Kofi", "Esi"]);
  });

  it("is the signers of today while it can still be answered or stopped, whatever we say", () => {
    for (const status of ["asked", "waiting"] as const) {
      expect(names(demoQuestion({ status, former }))).toEqual(["Ama", "Kofi", "Esi"]);
    }
  });

  it("shows an answer even if nobody knows any more whose it was", () => {
    const answers = [{ signer: abena, action: paid }];
    const question = demoQuestion({ status: "done", action: paid, answers, sealedBy: [abena] });
    expect(names(question)).toEqual(["Ama", "Kofi", "Esi", `Former signer ${short(abena)}`]);
  });

  it("doesn't take someone for a signer who isn't one any more", () => {
    const question = demoQuestion({ status: "done", action: paid, former });
    expect(hereAt(hereFor(vault, yaw), question).me).toBeNull();
    expect(hereAt(hereFor(vault, me), question).me?.name).toBe("Kofi");
    // Esi signs now, but had no say in this one.
    expect(hereAt(hereFor(vault, esi.publicKey()), question).me).toBeNull();
  });
});
