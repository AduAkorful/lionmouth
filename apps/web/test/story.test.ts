import { type AttackView, bytesToBase64, type QuestionView, THEFT } from "@lionmouth/shared";
import { Address, Keypair, nativeToScVal, StrKey, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { peopleOf } from "../src/data/people.ts";
import { demoQuestion } from "../src/landing/demo-question.ts";
import { attackIn, eventIn, headlineOf, isTheirs, outcomeOf } from "../src/thief/story.ts";

const [ama, kofi, esi, acme, thief] = Array.from({ length: 5 }, () =>
  Keypair.random().publicKey(),
) as [string, string, string, string, string];
const people = peopleOf(
  THEFT.signers.map((name, i) => ({ name, wallet: [ama, kofi, esi][i]! })),
  null,
);
const contract = StrKey.encodeContract(new Uint8Array(32).fill(9));

const pool = (name: string, units: bigint, to?: string) => {
  const values = [
    new Address(contract).toScVal(),
    new Address(contract).toScVal(),
    nativeToScVal(units, { type: "i128" }),
    ...(to ? [new Address(to).toScVal()] : []),
  ];
  return {
    kind: "call" as const,
    contract: "Pool",
    function: name,
    names: ["owner", "token", "amount", ...(to ? ["to"] : [])],
    args: bytesToBase64(xdr.ScVal.scvVec(values).toXDR()),
    money: [],
  };
};
const honest = pool("withdraw", THEFT.bill, acme);
const theirs = pool("withdraw", THEFT.falseBill, thief);

const attack = (change: Partial<AttackView>): AttackView => ({
  kind: "bill",
  fooled: [],
  question: 2,
  refused: null,
  over: true,
  failed: null,
  ...change,
});
const tell = (change: Partial<AttackView>, question: Partial<QuestionView>) => {
  const { title, says } = outcomeOf(attack(change), demoQuestion(question), people, thief);
  // Amounts have a space that never breaks.
  return `${title}. ${says}`.replace(/\u00a0/g, " ");
};

describe("the story of a robbery", () => {
  it("reads who gets how much from the call itself", () => {
    expect(headlineOf(theirs, thief)).toEqual({ large: "400", small: ["XLM to you"] });
    expect(headlineOf(honest, thief)).toEqual({ large: "10", small: ["XLM to Acme"] });
    expect(headlineOf(pool("deposit", THEFT.taken), thief)).toEqual({
      large: "300",
      small: ["XLM to the pool"],
    });
    expect(isTheirs(demoQuestion({ action: theirs }), thief)).toBe(true);
    expect(isTheirs(demoQuestion({ action: honest }), thief)).toBe(false);
    expect(isTheirs(demoQuestion({ action: null }), thief)).toBe(false);
  });

  it("says who was attacked, and how", () => {
    expect(attackIn(attack({ fooled: [kofi] }), people)).toBe("You sent a false bill to Kofi");
    expect(attackIn(attack({ fooled: [esi, ama] }), people)).toBe(
      "You sent a false bill to Ama and Esi",
    );
    expect(attackIn(attack({ kind: "key", fooled: [esi] }), people)).toBe("You used Esi's key");
    expect(attackIn(attack({ kind: "zero" }), people)).toBe("You hid a zero from all three");
  });

  it("only says the thief won when the vault really paid them", () => {
    const three = { fooled: [ama, kofi, esi] };
    expect(tell(three, { status: "done", action: theirs })).toContain("You did it. 400 XLM");
    const two = { fooled: [ama, kofi] };
    expect(tell(two, { status: "waiting", action: theirs })).toContain("Now it depends on Esi.");
    const stopped = tell(two, { status: "stopped", action: theirs, stoppedBy: esi });
    expect(stopped).toContain("Esi stopped it, so you get nothing. Ama and Kofi wrote");
    const one = { fooled: [kofi] };
    for (const status of ["waiting", "done"] as const) {
      expect(tell(one, { status, action: honest })).toContain(
        "Caught. Only Kofi believed you. Ama and Esi wrote what Acme really asked for",
      );
    }
    expect(tell({ kind: "key", fooled: [esi] }, { status: "no-match" })).toContain(
      "Ama and Kofi know of no refund",
    );
    for (const status of ["asked", "stopped"] as const) {
      expect(tell({ kind: "zero", fooled: [ama, kofi, esi] }, { status })).toContain(
        "wrote 300 XLM into the call and thought it was 30 XLM",
      );
    }
    for (const status of ["no-match", "expired", "stopped"] as const) {
      const lost = tell(three, { status });
      expect(lost).toContain("Nothing moved.");
      expect(lost).not.toContain("You did it");
    }
  });

  it("names whoever did each thing", () => {
    expect(eventIn("asked", ama, people)).toBe("Ama asked");
    expect(eventIn("stopped", esi, people)).toBe("Esi stopped it");
    expect(eventIn("no-match", null, people)).toContain("Too few match");
  });
});
