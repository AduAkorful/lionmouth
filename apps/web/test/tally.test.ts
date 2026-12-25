import type { ActionView, QuestionView } from "@lionmouth/shared";
import { describe, expect, it } from "vitest";

import { arcOf, peopleOf } from "../src/data/people.ts";
import {
  isLate,
  isStuck,
  leakIn,
  SEALING_GAP,
  stageOf,
  standingOf,
  tallyOf,
  wasOpened,
} from "../src/vault/tally.ts";
import {
  cantAct,
  changedAt,
  isHeldUp,
  isWaiting,
  proofOf,
  seatWords,
  tooFew,
} from "../src/vault/words.ts";
import { demoQuestion } from "../src/landing/demo-question.ts";

const people = peopleOf(
  ["ama", "kofi", "esi"].map((wallet) => ({ name: wallet, wallet })),
  "kofi",
);
const pay = (amount: string, payee = "Acme"): ActionView => ({
  kind: "pay",
  payee,
  asset: "USDC",
  amount,
});
const call = (name: string, args = "AAAA", names = ["bps"]): ActionView => ({
  kind: "call",
  contract: "Pool",
  function: name,
  names,
  args,
  money: [],
});
const names = (list: { name: string }[]) => list.map(({ name }) => name);

function decided(
  status: QuestionView["status"],
  answers: Record<string, ActionView>,
  action: ActionView | null,
): QuestionView {
  return demoQuestion({
    status,
    action,
    sealedBy: Object.keys(answers),
    answers: Object.entries(answers).map(([signer, action]) => ({ signer, action })),
  });
}

describe("reading a result", () => {
  it("puts everyone who wrote the winning answer together", () => {
    const answers = { ama: pay("50"), kofi: pay("50"), esi: pay("50") };
    const tally = tallyOf(decided("done", answers, pay("50")), people);
    expect(names(tally.agreed)).toEqual(["ama", "kofi", "esi"]);
  });

  it("sets apart whoever wrote another amount, payee or asset", () => {
    for (const other of [pay("500"), pay("50", "Adom Print"), { ...pay("50"), asset: "XLM" }]) {
      const answers = { ama: pay("50"), kofi: pay("50"), esi: other };
      const tally = tallyOf(decided("waiting", answers, pay("50")), people);
      expect(names(tally.agreed)).toEqual(["ama", "kofi"]);
      expect(names(tally.differed)).toEqual(["esi"]);
    }
  });

  it("sets apart whoever wrote another function, value or name for a value", () => {
    const right = call("set_fee");
    for (const other of [
      call("set_limit"),
      call("set_fee", "AAAB"),
      call("set_fee", "AAAA", ["days"]),
      pay("50"),
    ]) {
      const answers = { ama: right, kofi: right, esi: other };
      const tally = tallyOf(decided("waiting", answers, right), people);
      expect(names(tally.differed)).toEqual(["esi"]);
    }
  });

  it("counts an answer that never came as missing, not as different", () => {
    const question = decided("waiting", { ama: pay("50"), kofi: pay("50") }, pay("50"));
    expect(names(tallyOf(question, people).missing)).toEqual(["esi"]);
    expect(standingOf(question, people[2]!)).toBe("absent");
  });

  it("says that someone signed, even if their answer couldn't be opened", () => {
    const question = {
      ...decided("waiting", { ama: pay("50"), kofi: pay("50") }, pay("50")),
      sealedBy: ["ama", "kofi", "esi"],
    };
    const tally = tallyOf(question, people);
    expect([names(tally.unopened), names(tally.missing)]).toEqual([["esi"], []]);
    expect(standingOf(question, people[2]!)).toBe("unopened");
    expect(seatWords(question, people[2]!)).toBe("Not opened");
  });

  it("doesn't say how answers compare that nobody ever saw", () => {
    for (const status of ["stopped", "expired", "called-off"] as const) {
      const question = demoQuestion({ status, sealedBy: ["ama"] });
      expect(wasOpened(question)).toBe(false);
      expect(people.map((person) => seatWords(question, person))).toEqual([
        "Signed",
        "Didn't sign",
        "Didn't sign",
      ]);
    }
  });

  it("says nobody agreed when nothing was decided for", () => {
    const question = decided("no-match", { ama: pay("50"), kofi: pay("60") }, null);
    expect(tallyOf(question, people).agreed).toEqual([]);
    expect(standingOf(question, people[0]!)).toBe("differs");
  });

  it("doesn't blame anyone when too few signed, but nobody wrote anything else", () => {
    const question = decided("no-match", { ama: pay("50") }, null);
    expect(people.map((person) => seatWords(question, person))).toEqual([
      "Signed",
      "Didn't sign",
      "Didn't sign",
    ]);
  });

  it("still shows the answers of a request that waited and then ran out of time", () => {
    const answers = { ama: pay("50"), kofi: pay("50"), esi: pay("500") };
    const question = decided("expired", answers, pay("50"));
    expect(people.map((person) => standingOf(question, person))).toEqual([
      "signed",
      "signed",
      "differs",
    ]);
    const unopened = { ...question, answers: [], action: null };
    expect(people.map((person) => standingOf(unopened, person))).toEqual(Array(3).fill("signed"));
  });

  it("shows only who signed before the answers open", () => {
    const question = demoQuestion({ sealedBy: ["ama"] });
    expect(people.map((person) => standingOf(question, person))).toEqual([
      "signed",
      "absent",
      "absent",
    ]);
  });
});

describe("what can be done about a request", () => {
  const question = demoQuestion({ opensAt: 1_000 });

  it("takes answers until the vault closes the letterbox", () => {
    expect(stageOf(question, 1_000 - SEALING_GAP - 1)).toBe("sealing");
    expect(stageOf(question, 1_000 - SEALING_GAP)).toBe("opening");
  });

  it("needs a signer once its answers had ten minutes to open", () => {
    expect(isStuck(question, 1_599)).toBe(false);
    expect(isStuck(question, 1_600)).toBe(true);
    expect(isStuck({ ...question, status: "waiting" }, 1_600)).toBe(false);
  });

  it("is late when opening it takes longer than it should", () => {
    expect(isLate(question, 1_044)).toBe(false);
    expect(isLate(question, 1_045)).toBe(true);
    expect(isLate({ ...question, status: "done" }, 1_045)).toBe(false);
  });

  it("can be stopped in peace only while it waits", () => {
    const waiting = demoQuestion({ status: "waiting", waitsUntil: 2_000 });
    expect(isWaiting(waiting, 1_999)).toBe(true);
    expect(isWaiting(waiting, 2_000)).toBe(false);
    expect(isWaiting(question, 0)).toBe(false);
  });

  it("is held up only once it should have been done", () => {
    const short = { asset: "USDC", amount: "5" };
    const waiting = demoQuestion({ status: "waiting", waitsUntil: 2_000, problem: "No.", short });
    expect(isHeldUp(waiting, 1_999)).toBe(false);
    expect(isHeldUp(waiting, 2_000)).toBe(true);
    expect(cantAct(waiting)).toMatch(/short of money/);
    expect(isHeldUp({ ...waiting, problem: null }, 2_000)).toBe(false);
    expect(isHeldUp({ ...question, problem: "No." }, 1_044)).toBe(false);
    expect(isHeldUp({ ...question, problem: "No." }, 1_045)).toBe(true);
    expect(cantAct({ ...question, problem: "No." })).toMatch(/can't be opened/);
  });

  it("goes by the last time it became what it is, or by when it opened", () => {
    const step = (kind: "waiting" | "paid", at: number) => ({
      kind,
      at,
      signer: null,
      transaction: "",
    });
    const paid = { ...question, status: "done" as const };
    expect(changedAt({ ...paid, history: [step("waiting", 5), step("paid", 9)] })).toBe(9);
    expect(changedAt({ ...paid, history: [] })).toBe(1_000);
    // The vault says that it is done a few seconds before anyone knows its transaction.
    expect(changedAt({ ...paid, history: [step("waiting", 5)] }, 90_000)).toBe(90_000);
  });

  it("links to what settled it, and to nothing until that is known", () => {
    const step = (kind: "sealed" | "waiting" | "paid" | "stopped", transaction: string) => ({
      kind,
      at: 5,
      signer: null,
      transaction,
    });
    const sealed = [step("sealed", "ama"), step("sealed", "esi")];
    const paid = { ...question, status: "done" as const };
    expect(proofOf({ ...paid, history: sealed })).toBeUndefined();
    expect(proofOf({ ...paid, history: [...sealed, step("paid", "pay")] })).toBe("pay");

    const waited = [...sealed, step("waiting", "opened")];
    expect(proofOf({ ...question, status: "waiting", history: waited })).toBe("opened");
    expect(proofOf({ ...question, status: "stopped", history: waited })).toBeUndefined();
    expect(proofOf({ ...question, status: "expired", history: sealed })).toBe("esi");
    expect(proofOf({ ...question, status: "called-off", history: [] })).toBeUndefined();
  });

  it("says that someone didn't sign once it is too late to", () => {
    const [ama] = people;
    const at = (now: number) => seatWords(question, ama!, { now });
    expect(at(1_000 - SEALING_GAP - 1)).toBe("Not signed yet");
    expect(at(1_000 - SEALING_GAP)).toBe("Didn't sign");
  });

  it("is decided once the vault says so, whatever the clock says", () => {
    expect(stageOf({ ...question, status: "done" }, 0)).toBe("decided");
  });
});

describe("a request's name", () => {
  const vault = {
    payees: [
      { name: "Acme", wallet: "" },
      { name: "Adom Print", wallet: "" },
    ],
    contracts: [{ name: "Pool", address: "" }],
  };

  it.each([
    "Invoice 1042",
    "December rent",
    "Lamps for room 3",
    "Acmesthetics order",
    "Lower the fee",
  ])("can be %s", (label) => expect(leakIn(label, vault)).toBeNull());

  it.each([
    "Invoice 5000 USDC",
    "Pay 20.5xlm",
    "$400 for lamps",
    "Invoice from acme",
    "adom print",
    "Acme-invoice",
    "adom_print #12",
    "rent/acme",
    "Lower the pool fee",
    "Fee to 2%",
    "Fee to 200 bps",
  ])("can't be %s", (label) => expect(leakIn(label, vault)).not.toBeNull());

  it("may say a name where it is about the vault itself, because everyone has to spell it", () => {
    for (const label of ["Add Kwik Print", "remove Acme", "Replace adom print"]) {
      expect(leakIn(label, vault)).toBeNull();
    }
    // It still isn't the place for an amount.
    expect(leakIn("Add 500 USDC", vault)).not.toBeNull();
  });
});

it("may name the only thing a vault can do anything with", () => {
  const contracts = [{ name: "Pool", address: "" }];
  expect(leakIn("Lower the pool fee", { payees: [], contracts })).toBeNull();
});

describe("too few signatures", () => {
  it("says how many came", () => {
    expect([0, 1, 2].map(tooFew)).toEqual([
      "Nobody signed in time",
      "Only one signed in time",
      "Too few signed",
    ]);
  });
});

describe("seats on a ring", () => {
  it("puts whoever is looking at the top, and shares the ring equally", () => {
    for (const count of [3, 5, 15]) {
      const team = peopleOf(
        Array.from({ length: count }, (_, i) => ({ name: `S${i}`, wallet: `w${i}` })),
        "w2",
      );
      expect(arcOf(2, team).at).toBeCloseTo(-Math.PI / 2);
      expect(arcOf(0, team).half * 2 * count).toBeCloseTo(Math.PI * 2);
      expect(arcOf(1, team).at - arcOf(0, team).at).toBeCloseTo((Math.PI * 2) / count);
    }
  });

  it("gives each of 15 signers a colour of their own", () => {
    const team = peopleOf(
      Array.from({ length: 15 }, (_, i) => ({ name: `S${i}`, wallet: null })),
      null,
    );
    expect(new Set(team.map(({ colour }) => colour)).size).toBe(15);
  });
});
