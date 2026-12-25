import {
  accountKey,
  type Change,
  type QuestionView,
  type VaultView,
  viewAction,
  viewKey,
} from "@lionmouth/shared";
import { rpc } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { compare, findAsked, findFlaw } from "../src/data/reads.ts";
import {
  acme,
  ama,
  asked,
  callPool,
  contract,
  DAY,
  esi,
  FakeStellar,
  kofi,
  NOW,
  pay,
  pool,
  usdc,
} from "./stellar.ts";

let stellar: FakeStellar;
let vault: string;
let seed = 60;
beforeEach(() => {
  stellar = new FakeStellar();
  vault = contract(seed++);
});
afterEach(() => vi.restoreAllMocks());

const view = (part: Partial<VaultView> = {}): VaultView => ({
  id: vault,
  name: "Studio money",
  needed: 2,
  wait: DAY,
  signers: [ama, kofi, esi].map((key, i) => ({
    name: ["Ama", "Kofi", "Esi"][i]!,
    wallet: key.publicKey(),
    key: viewKey(accountKey(key.publicKey())),
  })),
  assets: [{ code: "USDC", token: usdc.token, decimals: 7, balance: "0" }],
  payees: [{ name: "Acme", wallet: acme }],
  contracts: [{ name: "Pool", address: pool }],
  questions: [],
  ...part,
});
const shown = (id: number, part: Partial<QuestionView> = {}): QuestionView => ({
  id,
  label: `Invoice ${id}`,
  askedBy: ama.publicKey(),
  opensAt: NOW + DAY,
  expiresAt: 0,
  status: "asked",
  sealedBy: [],
  signedWithBoth: [],
  answers: [],
  action: null,
  waitsUntil: null,
  stoppedBy: null,
  problem: null,
  short: null,
  history: [],
  former: null,
  ...part,
});
const units = 50_000_000n;
const wrote = viewAction(pay("Acme", units));
const waiting = (id: number, until = NOW + 60) =>
  asked(id, {
    opens_at: BigInt(NOW - DAY),
    status: { tag: "Waiting", values: [pay("Acme", units), BigInt(until)] },
  });
const shownWaiting = (id: number, part: Partial<QuestionView> = {}) =>
  shown(id, {
    opensAt: NOW - DAY,
    status: "waiting",
    action: wrote,
    waitsUntil: NOW + 60,
    ...part,
  });

describe("comparing a vault's page with the vault", () => {
  it("finds nothing when they say the same", async () => {
    stellar.questions = [waiting(1), asked(2)];
    await expect(compare(view({ questions: [shown(2), shownWaiting(1)] }))).resolves.toBeNull();
  });

  it.each<[string, Partial<VaultView>, RegExp]>([
    ["a payee's wallet", { payees: [{ name: "Acme", wallet: esi.publicKey() }] }, /payees/],
    [
      "the decimals",
      { assets: [{ code: "USDC", token: usdc.token, decimals: 8, balance: "0" }] },
      /assets/,
    ],
    ["the number needed", { needed: 1 }, /signatures/],
    ["the wait", { wait: 60 }, /wait/],
    ["a contract", { contracts: [{ name: "Pool", address: contract(9) }] }, /contracts/],
    [
      "the ordinary half of a signer's key",
      {
        signers: view().signers.map((signer) => ({
          ...signer,
          key: { ...signer.key, ordinary: "ab".repeat(32) },
        })),
      },
      /key/,
    ],
    [
      "the kind of a signer's key",
      {
        signers: view().signers.map((signer) => ({
          ...signer,
          key: { ...signer.key, quantumSafe: "ab".repeat(32) },
        })),
      },
      /key/,
    ],
  ])("notices that %s is false", async (_, lie, words) => {
    await expect(compare(view(lie))).resolves.toMatch(words);
  });

  it("notices a vault that isn't one of ours, whatever the page says", async () => {
    stellar.code = "ab".repeat(32);
    await expect(compare(view())).resolves.toMatch(/Lionmouth's code/);
    stellar.code = new FakeStellar().code;
  });

  it.each<[string, Partial<QuestionView>, RegExp]>([
    ["another amount", { action: viewAction(pay("Acme", 5n)) }, /does something else/],
    ["another payee", { action: viewAction(pay("Adom", units)) }, /does something else/],
    ["a call instead", { action: viewAction(callPool("pause")) }, /does something else/],
    ["nothing decided", { action: null }, /does something else/],
    ["another time", { waitsUntil: NOW + DAY }, /done at a different time/],
    ["another opening time", { opensAt: NOW }, /opens at a different time/],
    ["another name", { label: "Invoice 7" }, /really "Invoice 1"/],
    ["another stage", { status: "stopped" }, /isn't at the stage/],
    ["answers nobody gave", { answers: [{ signer: ama.publicKey(), action: wrote }] }, /answers/],
  ])("notices a waiting request shown with %s", async (_, lie, words) => {
    stellar.questions = [waiting(1)];
    await expect(compare(view({ questions: [shownWaiting(1, lie)] }))).resolves.toMatch(words);
  });

  it("notices one that is missing, however many newer ones there are", async () => {
    stellar.questions = [waiting(1), ...Array.from({ length: 80 }, (_, i) => asked(i + 2))];
    const newer = stellar.questions.slice(1).map(({ id }) => shown(id));
    await expect(compare(view({ questions: newer }))).resolves.toMatch(/"Invoice 1" isn't shown/);
    await expect(compare(view({ questions: [...newer, shownWaiting(1)] }))).resolves.toBeNull();
  });

  it("goes by Stellar's clock, so nobody can hide one by lying about the time", async () => {
    vi.useFakeTimers({ now: (NOW + 90 * DAY) * 1000, toFake: ["Date"] });
    stellar.questions = [waiting(1)];
    await expect(compare(view())).resolves.toMatch(/isn't shown/);
    vi.useRealTimers();
  });

  it("notices a request that the vault doesn't have", async () => {
    await expect(compare(view({ questions: [shown(1)] }))).resolves.toMatch(/has no request/);
  });

  it("knows a request that was given up, and one that ran out of time", async () => {
    stellar.questions = [
      asked(1, { status: { tag: "Abandoned", values: [ama.publicKey()] } }),
      asked(2, { opens_at: BigInt(NOW - DAY) }),
      waiting(3, NOW - DAY),
    ];
    const questions = [
      shown(1, { status: "stopped", stoppedBy: ama.publicKey() }),
      shown(2, { opensAt: NOW - DAY, status: "expired" }),
      shownWaiting(3, { status: "expired", waitsUntil: NOW - DAY }),
    ];
    await expect(compare(view({ questions }))).resolves.toBeNull();
  });

  it("takes a request that the signers' change called off for what it is", async () => {
    const calledOff = { tag: "CalledOff", values: undefined as never } as const;
    stellar.questions = [
      asked(1, { status: calledOff }),
      asked(2, { status: calledOff, opens_at: BigInt(NOW - 3 * DAY) }),
      asked(3, { opens_at: BigInt(NOW - 3 * DAY) }),
    ];
    // Nobody announces it for a request that had run out of time before, so both are true.
    const questions = [
      shown(1, { status: "called-off" }),
      shown(2, { status: "expired", opensAt: NOW - 3 * DAY }),
      shown(3, { status: "called-off", opensAt: NOW - 3 * DAY }),
    ];
    await expect(compare(view({ questions }))).resolves.toBeNull();
  });

  it("notices a request that is shown as called off while it can still be answered", async () => {
    stellar.questions = [asked(1)];
    const questions = [shown(1, { status: "called-off" })];
    await expect(compare(view({ questions }))).resolves.toMatch(/isn't at the stage/);
  });

  it("goes by the lists as they are now, since the signers can change them", async () => {
    await expect(compare(view())).resolves.toBeNull();
    stellar.payees = [...stellar.payees, { name: "Kwik Print", wallet: esi.publicKey() }];
    await expect(compare(view())).resolves.toMatch(/payees/);
  });

  it("reads a request that is settled only once", async () => {
    const done = callPool("pause");
    stellar.questions = [asked(1, { status: { tag: "Done", values: [done] } }), asked(2)];
    const questions = [shown(2), shown(1, { status: "done", action: viewAction(done) })];
    await expect(compare(view({ questions }))).resolves.toBeNull();
    stellar.tried.length = 0;
    await expect(compare(view({ questions }))).resolves.toBeNull();
    expect(stellar.tried.filter((name) => name === "question")).toHaveLength(1);
  });

  it("stops looking once everything older must be over", async () => {
    const long = BigInt(NOW - 40 * DAY);
    stellar.questions = Array.from({ length: 200 }, (_, i) => asked(i + 1, { opens_at: long }));
    const questions = stellar.questions
      .slice(-50)
      .map(({ id }) => shown(id, { opensAt: Number(long), status: "expired" }));
    await expect(compare(view({ questions }))).resolves.toBeNull();
    expect(stellar.tried.filter((name) => name === "question")).toHaveLength(10);
  });
});

describe("what only Stellar knows about a change", () => {
  const kwik = esi.publicKey();
  const addPayee = (name: string, wallet = kwik): Change => ({
    tag: "AddPayee",
    values: [{ name, wallet }],
  });
  const addContract = (address: string): Change => ({
    tag: "AddContract",
    values: [{ name: "Swap", address }],
  });

  it("is that a name stood for another address before", async () => {
    stellar.former.set("kwik print", acme);
    await expect(findFlaw(vault, addPayee("Kwik Print"))).resolves.toMatch(/once knew another/);
    await expect(findFlaw(vault, addPayee("Kwik Print", acme))).resolves.toBeNull();
    await expect(findFlaw(vault, addPayee("Kwik Print 2"))).resolves.toBeNull();
  });

  it("is that a contract doesn't exist", async () => {
    stellar.missing.add(contract(9));
    await expect(findFlaw(vault, addContract(contract(9)))).resolves.toMatch(/no contract/);
    await expect(findFlaw(vault, addContract(contract(10)))).resolves.toBeNull();
  });

  it("isn't guessed when Stellar can't be reached", async () => {
    await expect(findFlaw(vault, addContract(contract(10)))).resolves.toBeNull();
    vi.spyOn(rpc.Server.prototype, "getContractInstance").mockRejectedValue(new Error("Offline"));
    await expect(findFlaw(vault, addContract(contract(10)))).rejects.toThrow("Offline");
  });
});

describe("looking for a question whose reply got lost", () => {
  const me = ama.publicKey();
  it("finds only the very one that was sent", async () => {
    stellar.questions = [
      asked(1),
      asked(2, { label: "Rent" }),
      asked(3, { asked_by: esi.publicKey() }),
    ];
    const at = NOW + DAY;
    await expect(findAsked(vault, me, "Invoice 1", [at - 60, at])).resolves.toBe(1);
    await expect(findAsked(vault, me, "Invoice 1", [at - 60])).resolves.toBeNull();
    await expect(findAsked(vault, me, "Invoice 3", [at])).resolves.toBeNull();
  });
});
