import { type ActionView, bytesToBase64, type QuestionView } from "@lionmouth/shared";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { peopleOf } from "../src/data/people.ts";
import { demoQuestion } from "../src/landing/demo-question.ts";
import { factsOf, headlineOf, onlyPays } from "../src/vault/action.ts";
import { outcomeOf } from "../src/vault/outcome.ts";
import { tallyOf } from "../src/vault/tally.ts";
import { acme, contract, DAY, NOW, pool, usdc } from "./stellar.ts";

const vault = {
  id: contract(1),
  name: "Studio money",
  needed: 2,
  wait: DAY,
  signers: [],
  questions: [],
  assets: [{ code: "USDC", token: usdc.token, decimals: 7, balance: "0" }],
  payees: [{ name: "Acme", wallet: acme }],
  contracts: [{ name: "Pool", address: pool }],
};
const people = peopleOf(
  ["Ama", "Kofi", "Esi"].map((name) => ({ name, wallet: name })),
  "Kofi",
);
const u32 = (value: number) => nativeToScVal(value, { type: "u32" });

type Call = Extract<ActionView, { kind: "call" }>;
const call = (name: string, values: Record<string, xdr.ScVal>, part: Partial<Call> = {}): Call => ({
  kind: "call",
  contract: "Pool",
  function: name,
  names: Object.keys(values),
  args: bytesToBase64(xdr.ScVal.scvVec(Object.values(values)).toXDR()),
  money: [],
  ...part,
});
const pay = (amount: string): ActionView => ({
  kind: "pay",
  payee: "Acme",
  asset: "USDC",
  amount,
});
const setFee = (bps: number) => call("set_fee", { bps: u32(bps) });

describe("what stands in a ring", () => {
  it("is the money and the payee of a payment", () => {
    expect(headlineOf(pay("50000000000"), vault)).toEqual({
      large: "5,000",
      small: ["USDC", "Acme"],
    });
  });

  it("is the value of a call, or its money, or else its function", () => {
    expect(headlineOf(setFee(200), vault)).toEqual({
      large: "200",
      small: ["bps in set_fee", "Pool"],
    });
    const money = [{ payee: "Pool", asset: "USDC", amount: "4000000000" }];
    expect(headlineOf(call("deposit", {}, { money }), vault).large).toBe("400");
    expect(headlineOf(call("pause", {}), vault)).toEqual({ large: "pause", small: ["on Pool"] });
    const long = call("set_protocol_fee_receiver", {});
    expect(headlineOf(long, vault)).toEqual({
      large: "Call",
      small: ["set_protocol_fee_receiver", "on Pool"],
    });
  });

  it("is whatever the answers don't agree on", () => {
    const limits = (daily: number) => call("limits", { each: u32(5), daily: u32(daily) });
    const all = [limits(10), limits(10), limits(90)];
    expect(all.map((one) => headlineOf(one, vault, all).large)).toEqual(["10", "10", "90"]);
    const mixed = [setFee(200), call("pause", {})];
    expect(headlineOf(mixed[0]!, vault, mixed).large).toBe("set_fee");
  });

  it("is never an address, which would say nothing there", () => {
    const setAdmin = call("set_admin", { admin: new Address(acme).toScVal() });
    expect(headlineOf(setAdmin, vault).large).toBe("set_admin");
  });
});

it("shows an address by the name the vault has for it, and any other in full", () => {
  const stranger = contract(77);
  const facts = factsOf(
    call("move", {
      to: new Address(acme).toScVal(),
      from: new Address(vault.id).toScVal(),
      via: new Address(stranger).toScVal(),
    }),
    vault,
  );
  expect(facts.map(({ value }) => value)).toEqual([
    "Pool",
    "move",
    "Acme",
    "This vault",
    stranger,
    "None",
  ]);
});

describe("the words of a result", () => {
  const tell = (status: QuestionView["status"], answers: (ActionView | null)[], part = {}) => {
    const given = answers.flatMap((action, i) =>
      action ? [{ signer: people[i]!.wallet!, action }] : [],
    );
    const question = demoQuestion({
      status,
      answers: given,
      sealedBy: given.map(({ signer }) => signer),
      waitsUntil: NOW + DAY,
      ...part,
    });
    return outcomeOf(vault, question, tallyOf(question, people), NOW, { stop: true });
  };
  const fee = setFee(200);

  it("name the call that was made, and not a payment", () => {
    const { title, says } = tell("done", [fee, fee, fee], { action: fee });
    expect(title).toBe("The vault called set_fee on Pool");
    expect(says).toBe(
      "You, Ama and Esi signed the same answer, so the vault made the call at once.",
    );
  });

  it("tell who differs while a call waits", () => {
    const { title, says } = tell("waiting", [fee, fee, setFee(900)], { action: fee });
    expect(title).toMatch(/^The vault calls set_fee /);
    expect(says).toMatch(/but Esi signed a different one\. So the call waits a day/);
  });

  it("say that nothing was paid only where a payment was asked for", () => {
    expect(tell("no-match", [fee, setFee(1), setFee(2)]).title).toBe(
      "No match, so nothing happened",
    );
    expect(tell("no-match", [pay("1"), pay("2"), pay("3")]).title).toBe(
      "No match, so nothing was paid",
    );
    expect(tell("no-match", [fee, null, null]).title).toBe("Too few signed, so nothing happened");
    expect(tell("stopped", [fee, fee, null], { action: fee, stoppedBy: "Esi" }).says).toMatch(
      /^Esi stopped this call\./,
    );
  });

  it("call it a payment before the answers are known only if the vault can do nothing else", () => {
    const asked = demoQuestion({});
    expect(onlyPays(vault, asked)).toBe(false);
    expect(onlyPays({ contracts: [] }, asked)).toBe(true);
    expect(onlyPays(vault, demoQuestion({ action: pay("1") }))).toBe(true);
  });
});
