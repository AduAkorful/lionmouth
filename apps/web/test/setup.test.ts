import type { SetupView, VaultView } from "@lionmouth/shared";
import { accountKey, ASSETS, viewKey } from "@lionmouth/shared";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { factsOfSetup, factsOfView, firstDifference } from "../src/data/facts.ts";
import {
  checkStep,
  emptyDraft,
  fieldOf,
  person,
  reachable,
  termsOf,
  VAULT_NAME,
  withSigners,
} from "../src/setup/draft.ts";

const address = () => Keypair.random().publicKey();
const pool = StrKey.encodeContract(new Uint8Array(32).fill(4));
const usurper = StrKey.encodeContract(new Uint8Array(32).fill(5));
const filled = () => ({
  ...emptyDraft(),
  name: "  Studio   vault ",
  signers: [person("Ama"), person("Kofi"), person("Esi")],
  payees: [person("Acme", address())],
  contracts: [person("Pool", pool)],
});

describe("filling in a new vault", () => {
  it("accepts a complete one at every step", () => {
    for (const step of ["people", "rule", "money", "review"] as const) {
      expect(checkStep(step, filled())).toBeNull();
    }
    expect(termsOf(filled()).name).toBe("Studio vault");
  });

  it("asks for the first thing that is missing", () => {
    const nameless = { ...filled(), signers: [person("Ama"), person(), person()] };
    expect(checkStep("people", emptyDraft())).toEqual({
      says: "Give the multisig a name.",
      field: VAULT_NAME,
    });
    expect(checkStep("people", nameless)).toEqual({
      says: "Signer 2 needs a name.",
      field: fieldOf("signers", 1, "name"),
    });
    expect(checkStep("money", { ...filled(), assets: [] })?.says).toMatch(/at least one asset/);
    expect(checkStep("money", { ...filled(), payees: [person("Acme")] })).toEqual({
      says: "Acme needs an address.",
      field: fieldOf("payees", 0, "address"),
    });
  });

  it("refuses two signers with one name, and an address that isn't one", () => {
    const twice = [person("Ama"), person("ama"), person("Esi")];
    const people = checkStep("people", { ...filled(), signers: twice });
    expect(people?.says).toMatch(/Two signers/);
    expect(people?.field).toBe(fieldOf("signers", 1, "name"));
    const money = checkStep("money", { ...filled(), payees: [person("Acme", "GABC")] });
    expect(money?.says).toMatch(/isn't a Stellar address/);
    expect(money?.field).toBe(fieldOf("payees", 0, "address"));
  });

  it("needs no payee and no contract", () => {
    expect(checkStep("money", { ...filled(), payees: [], contracts: [] })).toBeNull();
    expect(checkStep("money", { ...filled(), payees: [person()], contracts: [] })).toBeNull();
    expect(checkStep("money", { ...filled(), payees: [] })).toBeNull();
    expect(checkStep("money", { ...filled(), contracts: [] })).toBeNull();
  });

  it("leaves out lines nobody filled in, and still points at the right one", () => {
    const payees = [person(), person("Acme", address()), person("  "), person("Volta", "GABC")];
    expect(termsOf({ ...filled(), payees }).payees).toHaveLength(2);
    expect(checkStep("money", { ...filled(), payees })?.field).toBe(
      fieldOf("payees", 3, "address"),
    );
  });

  it("refuses a contract with a payee's name, or a person's address", () => {
    const named = { ...filled(), contracts: [person("acme", pool)] };
    expect(checkStep("money", named)).toMatchObject({
      says: expect.stringMatching(/payee is called/),
      field: fieldOf("contracts", 0, "name"),
    });
    const someone = { ...filled(), contracts: [person("Pool", address())] };
    expect(checkStep("money", someone)?.field).toBe(fieldOf("contracts", 0, "address"));
  });

  it("points at the vault's own name when that can't be used", () => {
    expect(checkStep("people", { ...filled(), name: "Café" })?.field).toBe(VAULT_NAME);
  });

  it("shows a step only once the ones before it are right", () => {
    expect(reachable(null, filled())).toBe("people");
    expect(reachable("nonsense", filled())).toBe("people");
    expect(reachable("review", filled())).toBe("review");
    expect(reachable("review", { ...filled(), payees: [person("Acme")] })).toBe("money");
    expect(reachable("review", emptyDraft())).toBe("people");
    // Nothing is asked for yet, so typing the last name mustn't move the page on by itself.
    expect(reachable(null, { ...filled(), payees: [], contracts: [] })).toBe("people");
  });

  it("keeps the number of signatures between more than half and fewer than all", () => {
    const draft = { ...filled(), needed: 2 };
    const five = withSigners(draft, [...draft.signers, person("Yaw"), person("Abena")]);
    expect(five.needed).toBe(3);
    expect(withSigners({ ...five, needed: 4 }, draft.signers).needed).toBe(2);
  });
});

describe("comparing a vault with what was agreed", () => {
  const wallets = [address(), address(), address()];
  const terms = termsOf(filled());
  const setup: SetupView = {
    id: "1",
    terms,
    seats: terms.signers.map(({ name }, i) => ({
      name,
      wallet: wallets[i]!,
      signature: "",
      quantumSafe: null,
    })),
    vault: null,
    creating: false,
    createdAt: 0,
    expiresAt: 0,
  };
  const vault = {
    ...terms,
    signers: setup.seats.map(({ name, wallet }) => ({
      name,
      wallet: wallet!,
      key: viewKey(accountKey(wallet!)),
    })),
    assets: ASSETS.filter(({ code }) => code === "XLM").map(({ code, token }) => ({
      code,
      token,
      decimals: 7,
      balance: "0",
    })),
  } as unknown as VaultView;
  const against = (part: Partial<VaultView>) =>
    firstDifference(factsOfView({ ...vault, ...part }), factsOfSetup(setup));

  it("finds nothing wrong with the vault that was agreed", () => expect(against({})).toBeNull());

  it("notices every kind of change", () => {
    const [first, second, third] = vault.signers;
    expect(against({ name: "Other" })).toMatch(/name/);
    expect(against({ needed: 3 })).toMatch(/signatures/);
    expect(against({ wait: 60 })).toMatch(/wait/);
    expect(against({ signers: [first!, second!, { ...third!, wallet: address() }] })).toMatch(
      /signers/,
    );
    expect(against({ signers: [second!, first!, third!] })).toMatch(/signers/);
    expect(against({ payees: [{ name: "Acme", wallet: address() }] })).toMatch(/payees/);
    expect(against({ contracts: [{ name: "Pool", address: usurper }] })).toMatch(/contracts/);
    expect(against({ contracts: [] })).toMatch(/contracts/);
    const [ama, ...others] = vault.signers;
    const stronger = { ...ama!, key: { ...ama!.key, quantumSafe: "ab".repeat(32) } };
    expect(against({ signers: [stronger, ...others] })).toMatch(/key/);
    expect(against({ assets: [{ ...vault.assets[0]!, token: "C" }] })).toMatch(/assets/);
  });

  it("never matches while a seat is empty", () => {
    const seats = setup.seats.map((seat, i) => (i === 0 ? { ...seat, wallet: null } : seat));
    expect(firstDifference(factsOfView(vault), factsOfSetup({ ...setup, seats }))).toMatch(
      /signers/,
    );
  });
});
