import { bytesToHex } from "@noble/hashes/utils.js";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import {
  checkTerms,
  flawInTerms,
  hashTerms,
  hasJoined,
  neededRange,
  provenKey,
  quantumSafePair,
  seatKey,
  type SetupTerms,
  writeJoin,
} from "../src/index.js";

const wallet = (fill: number) => StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(fill));
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const OTHER = StrKey.encodeContract(new Uint8Array(32).fill(8));
const SETUP = "0f".repeat(16);
const TERMS: SetupTerms = {
  name: "Studio money",
  signers: [
    { name: "Ama", wallet: wallet(1) },
    { name: "Kofi", wallet: null },
    { name: "Esi", wallet: null },
  ],
  needed: 2,
  wait: 86_400,
  assets: ["XLM", "USDC"],
  payees: [
    { name: "Acme", wallet: wallet(2) },
    { name: "Treasury", wallet: CONTRACT },
  ],
  contracts: [{ name: "Pool", address: CONTRACT }],
};
const people = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ name: `Person ${i}`, wallet: null }));
const contracts = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `Contract ${i}`,
    address: StrKey.encodeContract(new Uint8Array(32).fill(80 + i)),
  }));
const payees = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ name: `Payee ${i}`, wallet: wallet(40 + i) }));

describe("neededRange", () => {
  it.each([
    [3, 2, 2],
    [4, 3, 3],
    [5, 3, 4],
    [15, 8, 14],
  ])("for %i signers is %i to %i", (signers, min, max) => {
    expect(neededRange(signers)).toEqual({ min, max });
  });
});

describe("checkTerms", () => {
  it.each<[string, Partial<SetupTerms>]>([
    ["these terms", {}],
    ["the shortest wait", { wait: 60 }],
    ["the longest wait", { wait: 14 * 86_400 }],
    ["the most signers", { signers: people(15), needed: 8 }],
    ["the most payees", { payees: payees(20) }],
    ["the most contracts", { contracts: contracts(20) }],
    ["nobody to pay, but something to call", { payees: [] }],
    ["nothing to call, but someone to pay", { contracts: [] }],
    ["a signer who is also a payee", { payees: [{ name: "Ama", wallet: wallet(1) }] }],
  ])("accepts %s", (_, change) => expect(checkTerms({ ...TERMS, ...change })).toBeNull());

  const [ama, kofi, esi] = TERMS.signers as [Named, Named, Named];
  type Named = SetupTerms["signers"][number];
  it.each<[string, Partial<SetupTerms>, string]>([
    ["no name", { name: "" }, "The vault can't be called"],
    ["a name with a colon", { name: "Rent: pay" }, '"Rent: pay"'],
    ["a name with an accent", { name: "José" }, "without accents"],
    ["two signers", { signers: people(2) }, "between 3 and 15 signers"],
    ["16 signers", { signers: people(16), needed: 9 }, "between 3 and 15 signers"],
    ["one signature", { needed: 1 }, "signatures can be needed"],
    ["every signature", { needed: 3 }, "signatures can be needed"],
    ["half the signers", { signers: people(4), needed: 2 }, "signatures can be needed"],
    ["part of a signature", { signers: people(5), needed: 3.5 }, "signatures can be needed"],
    ["too short a wait", { wait: 59 }, "The wait"],
    ["too long a wait", { wait: 14 * 86_400 + 1 }, "The wait"],
    ["a wait that isn't a number", { wait: NaN }, "The wait"],
    ["no assets", { assets: [] }, "at least one asset"],
    ["an unknown asset", { assets: ["XLM", "DOGE"] }, "at least one asset"],
    ["an asset twice", { assets: ["XLM", "XLM"] }, "listed twice"],
    ["nothing to do", { payees: [], contracts: [] }, "someone it can pay or a contract"],
    ["21 payees", { payees: payees(21) }, "up to 20 payees"],
    ["21 contracts", { contracts: contracts(21) }, "up to 20 contracts"],
    ["a nameless signer", { signers: [ama, kofi, { ...esi, name: " " }] }, '" "'],
    ["names that differ only in case", { signers: [ama, kofi, { ...esi, name: "AMA" }] }, "AMA"],
    [
      "a wallet twice",
      { signers: [ama, kofi, { ...esi, wallet: ama.wallet }] },
      "Ama and Esi have the same wallet",
    ],
    [
      "two names for one payee",
      { payees: [...TERMS.payees, { name: "Twin", wallet: wallet(2) }] },
      "Acme and Twin have the same address",
    ],
    ["a contract as a signer", { signers: [ama, kofi, { ...esi, wallet: CONTRACT }] }, "Esi's"],
    ["a payee without an address", { payees: [{ name: "Acme", wallet: "" }] }, "Acme's address"],
    [
      "a person as a contract",
      { contracts: [{ name: "Pool", address: wallet(1) }] },
      "Pool's address isn't a contract's address",
    ],
    [
      "a contract called like a payee",
      { contracts: [{ name: "ACME", address: OTHER }] },
      "A payee is called ACME already",
    ],
    [
      "two contracts called the same",
      { contracts: [...TERMS.contracts, { name: "pool", address: OTHER }] },
      "Two contracts are called pool",
    ],
    [
      "two names for one contract",
      { contracts: [...TERMS.contracts, { name: "Twin", address: CONTRACT }] },
      "Pool and Twin have the same address",
    ],
  ])("refuses %s", (_, change, reason) => {
    expect(checkTerms({ ...TERMS, ...change })).toContain(reason);
  });
});

describe("flawInTerms", () => {
  it("says where the mistake is, so a form can point at it", () => {
    const signers = [...TERMS.signers.slice(0, 2), { name: "Esi", wallet: "G123" }];
    expect(flawInTerms({ ...TERMS, signers })?.line).toEqual({
      list: "signers",
      index: 2,
      part: "address",
    });
    const payees = [...TERMS.payees, { name: "acme", wallet: wallet(9) }];
    expect(flawInTerms({ ...TERMS, payees })?.line).toEqual({
      list: "payees",
      index: 2,
      part: "name",
    });
    const contracts = [{ name: "Pool", address: "C123" }];
    expect(flawInTerms({ ...TERMS, contracts })?.line).toEqual({
      list: "contracts",
      index: 0,
      part: "address",
    });
    expect(flawInTerms({ ...TERMS, wait: 1 })?.line).toBeNull();
    expect(flawInTerms(TERMS)).toBeNull();
  });
});

describe("hashTerms", () => {
  it("never changes for the same terms, or invites that are out would stop working", () => {
    expect(hashTerms(TERMS)).toBe(
      "98629ca8abd11d59685991ee6d920beb5f748046dc3ac78000799e638b3c3e40",
    );
    const { payees, name, ...rest } = TERMS;
    expect(hashTerms({ payees, ...rest, name })).toBe(hashTerms(TERMS));
  });

  it("changes with every part of the terms", () => {
    const [ama, kofi, esi] = TERMS.signers;
    const changes: Partial<SetupTerms>[] = [
      {},
      { name: "Studio Money" },
      { signers: [kofi!, ama!, esi!] },
      { signers: [ama!, kofi!, { ...esi!, wallet: wallet(3) }] },
      { needed: 3 },
      { wait: 60 },
      { assets: ["USDC", "XLM"] },
      { payees: [...TERMS.payees].reverse() },
      { payees: [{ name: "Acme", wallet: wallet(3) }, TERMS.payees[1]!] },
      { contracts: [] },
      { contracts: [{ name: "Pool", address: OTHER }] },
      { contracts: [{ name: "Pools", address: CONTRACT }] },
    ];
    const hashes = changes.map((change) => hashTerms({ ...TERMS, ...change }));
    expect(new Set(hashes).size).toBe(changes.length);
  });
});

describe("joining", () => {
  const key = Keypair.random();
  const pair = quantumSafePair(new Uint8Array(32).fill(5));
  const quantumSafe = bytesToHex(pair.key.values[0]);
  type Join = { setup?: string; terms?: SetupTerms; seat?: number; quantumSafe?: string | null };
  const words = ({ setup = SETUP, terms = TERMS, seat = 1, quantumSafe = null }: Join = {}) =>
    writeJoin(setup, terms, seat, quantumSafe);
  const sign = (join?: Join) => bytesToHex(key.signMessage(words(join)));
  const joined = (signature: string, change: { wallet?: string; quantumSafe?: string } = {}) =>
    hasJoined(SETUP, TERMS, 1, {
      wallet: key.publicKey(),
      signature,
      quantumSafe: null,
      ...change,
    });

  it("is one plain sentence that can't be mistaken for an answer", () => {
    const end = `The vault acts when 2 of 3 signers match. Setup ${SETUP}, terms ${hashTerms(TERMS)}`;
    expect(words()).toBe(`Join Studio money as Kofi. ${end}`);
    expect(words({ quantumSafe })).toBe(
      `Join Studio money as Kofi with quantum-safe key ${quantumSafe}. ${end}`,
    );
    expect(words() + words({ quantumSafe })).not.toContain(":");
    expect(() => words({ seat: 3 })).toThrow(RangeError);
  });

  it("accepts the wallet that signed", () => {
    expect(joined(sign())).toBe(true);
    expect(joined(sign({ quantumSafe }), { quantumSafe })).toBe(true);
  });

  it("refuses a signature for anything else, or by anyone else", () => {
    expect(joined(sign({ setup: "f0".repeat(16) }))).toBe(false);
    expect(joined(sign({ terms: { ...TERMS, wait: 60 } }))).toBe(false);
    expect(joined(sign({ seat: 2 }))).toBe(false);
    expect(joined(sign(), { wallet: Keypair.random().publicKey() })).toBe(false);
  });

  it("refuses to swap, add or leave out a quantum-safe key", () => {
    expect(joined(sign(), { quantumSafe })).toBe(false);
    expect(joined(sign({ quantumSafe }))).toBe(false);
    expect(joined(sign({ quantumSafe }), { quantumSafe: "00".repeat(32) })).toBe(false);
  });

  it("refuses what isn't a signature, a wallet or a key", () => {
    expect(joined("")).toBe(false);
    expect(joined("00".repeat(64))).toBe(false);
    expect(joined("zz".repeat(64))).toBe(false);
    expect(joined(sign(), { wallet: CONTRACT })).toBe(false);
    expect(joined(sign({ quantumSafe: "key" }), { quantumSafe: "key" })).toBe(false);
  });

  it("wants to see a quantum-safe key work before anyone relies on it", () => {
    const proof = (signed: string) => {
      const [key, signature] = pair.sign(signed).values as readonly [Uint8Array, Uint8Array];
      return { key: bytesToHex(key), signature: bytesToHex(signature) };
    };
    const good = proof(words({ quantumSafe }));
    expect(provenKey(SETUP, TERMS, 1, good)).toBe(quantumSafe);
    expect(provenKey(SETUP, TERMS, 2, good)).toBeNull();
    expect(provenKey(SETUP, TERMS, 1, proof(words()))).toBeNull();
    expect(provenKey(SETUP, TERMS, 1, { ...good, key: "00" })).toBeNull();
    expect(provenKey(SETUP, TERMS, 1, { ...good, signature: "00".repeat(3_309) })).toBeNull();
    expect(provenKey(SETUP, TERMS, 1, { ...good, key: "00".repeat(1_952) })).toBeNull();
  });

  it("gives the vault the key its signer will answer with", () => {
    expect(seatKey(key.publicKey(), null)).toEqual({
      tag: "Ed25519",
      values: [key.rawPublicKey()],
    });
    expect(seatKey(key.publicKey(), quantumSafe)).toEqual(pair.key);
  });
});
