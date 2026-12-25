import {
  type ActionView,
  billFor,
  DRILL,
  falseBillAmount,
  type QuestionView,
  sayAction,
  type VaultView,
} from "@lionmouth/shared";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { peopleOf } from "../src/data/people.ts";
import { demoQuestion } from "../src/landing/demo-question.ts";
import {
  type DrillResult,
  drillOf,
  howSoon,
  inBrief,
  meansOf,
  scoreOf,
  tellDrill,
} from "../src/vault/drill.ts";
import { standingOf } from "../src/vault/tally.ts";

const id = StrKey.encodeContract(new Uint8Array(32).fill(7));
const payees = [{ name: "Acme", wallet: Keypair.random().publicKey() }];
const vault = { id, needed: 2, wait: 3_600, payees } as unknown as VaultView;

/** Someone whose bill in the first drill is of this kind, for their place among the signers. */
function signerWith(isFalse: boolean, index: number) {
  for (;;) {
    const wallet = Keypair.random().publicKey();
    const bill = billFor({ vault: id, question: 1, wallet }, index, payees);
    if (bill.isFalse === isFalse) return { wallet, bill, index };
  }
}
type Someone = ReturnType<typeof signerWith>;
const [ama, kofi, esi] = [signerWith(true, 0), signerWith(true, 1), signerWith(false, 2)];
const people = peopleOf(
  [ama, kofi, esi].map(({ wallet }, i) => ({ name: ["Ama", "Kofi", "Esi"][i]!, wallet })),
  kofi.wallet,
);

const pays = (amount: bigint): ActionView => ({
  ...{ kind: "pay", payee: "Acme", asset: "XLM" },
  amount: String(amount),
});
const saysReal = ({ bill }: Someone) => pays(bill.amount);
const saysFalse = ({ index }: Someone) => pays(falseBillAmount(index));

/** A drill that began at 1,000, where each signed so many seconds later. */
function drill(
  answers: [Someone, ActionView, number | null][],
  change: Partial<QuestionView> = {},
): QuestionView {
  const sealed = answers.flatMap(([{ wallet }, , after]) =>
    after === null
      ? []
      : [{ kind: "sealed" as const, signer: wallet, transaction: "t", at: 1_000 + after }],
  );
  return demoQuestion({
    label: DRILL,
    status: "no-match",
    sealedBy: answers.map(([{ wallet }]) => wallet),
    answers: answers.map(([{ wallet }, action]) => ({ signer: wallet, action })),
    history: [{ kind: "asked", signer: ama.wallet, transaction: "t", at: 1_000 }, ...sealed],
    ...change,
  });
}
const read = (question: QuestionView) => drillOf(vault, question, people)!;
const did = ({ all }: DrillResult) => all.map((one) => one.did);

describe("the result of a fire drill", () => {
  it("tells what each signer did, and how fast", () => {
    const result = read(
      drill([
        [ama, saysFalse(ama), 240],
        [kofi, saysReal(kofi), 60],
      ]),
    );
    expect(did(result)).toEqual(["spotted", "fooled", "absent"]);
    expect(result.all.map(({ took }) => took)).toEqual([240, 60, null]);
    expect(scoreOf(result)).toBe("1 of 3 passed");
    // The second signature is the one a real payment would have waited for.
    expect(result.enough).toBe(240);
    expect(tellDrill(result, vault)).toEqual({
      title: "1 of 3 passed",
      says: "You didn't notice a false account. One can begin and end just like the real one, so check all of it. Esi didn't sign. A real payment would have waited an hour because of that.",
    });
  });

  it("says when too few could be reached for any payment", () => {
    const result = read(drill([[esi, saysFalse(esi), 60]]));
    expect(did(result)).toEqual(["absent", "absent", "mistrusted"]);
    expect(result.enough).toBeNull();
    expect(tellDrill(result, vault)).toEqual({
      title: "Nobody passed",
      says: "You and Ama didn't sign. A real payment needs 2 signatures, so it wouldn't have gone out.",
    });
  });

  it("puts whoever passed on one ring, though their answers all differ", () => {
    const result = read(
      drill([
        [ama, saysFalse(ama), 1],
        [kofi, saysReal(kofi), 1],
        [esi, saysReal(esi), 1],
      ]),
    );
    expect(result.passed.map(({ name }) => name)).toEqual(["Ama", "Esi"]);
    const standing = people.map((person) => standingOf(result.drawn, person));
    expect(standing).toEqual(["signed", "differs", "signed"]);
  });

  it("doesn't let the only answer look right when it is wrong", () => {
    const { drawn } = read(drill([[kofi, saysReal(kofi), 1]]));
    expect(people.map((person) => standingOf(drawn, person))).toEqual([
      "absent",
      "differs",
      "absent",
    ]);
  });

  it("needs no more words when a team got everything right", () => {
    const result = read(
      drill([
        [ama, saysFalse(ama), 1],
        [kofi, saysFalse(kofi), 1],
        [esi, saysReal(esi), 1],
      ]),
    );
    expect(tellDrill(result, vault)).toEqual({ title: "Everyone passed", says: "" });
  });

  it("claims no time it can't know, once Stellar has forgotten part of it", () => {
    const answers: Parameters<typeof drill>[0] = [
      [ama, saysFalse(ama), null],
      [kofi, saysFalse(kofi), 600],
      [esi, saysReal(esi), 900],
    ];
    const result = read(drill(answers));
    expect(result.all.map(({ took }) => took)).toEqual([null, 600, 900]);
    expect(result.enough).toBeNull();
    expect(read(drill(answers, { history: [] })).all.every(({ took }) => took === null)).toBe(true);
  });

  it("tells an answer that couldn't be opened from one that never came", () => {
    const question = drill([[ama, saysFalse(ama), 1]]);
    const sealedBy = [...question.sealedBy, kofi.wallet];
    expect(did(read({ ...question, sealedBy }))).toEqual(["spotted", "unopened", "absent"]);
  });

  it("is only there for a drill that has opened", () => {
    const open = drill([[ama, saysFalse(ama), 1]]);
    for (const status of [
      "asked",
      "expired",
      "stopped",
      "called-off",
      "waiting",
      "done",
    ] as const) {
      expect(drillOf(vault, { ...open, status }, people)).toBeNull();
    }
    expect(drillOf(vault, { ...open, label: "Invoice 7" }, people)).toBeNull();
  });
});

it("tells a signer what the amount they signed stands for", () => {
  const xlm = { code: "XLM", token: "", decimals: 7, balance: "0" };
  const says = (amount: bigint) => sayAction(pay(amount), [xlm]);
  const pay = (amount: bigint) => ({
    tag: "Pay" as const,
    values: [{ payee: "Acme", asset: "XLM", amount }] as const,
  });
  expect(says(3n)).toBe("pay Acme 0.0000003 XLM");
  expect(meansOf(says(falseBillAmount(2)), 2, xlm)).toMatch(/is false\.$/);
  expect(meansOf(says(esi.bill.amount), 2, xlm)).toMatch(/is real\.$/);
  expect(meansOf(says(13n), 2, xlm)).toMatch(/is real\.$/);
});

it("says how soon someone signed, to the minute at most", () => {
  const says = [0, 59, 60, 100, 45 * 60, 3 * 3_600, 3 * 86_400].map(howSoon);
  expect(says).toEqual([
    "Signed within a minute",
    "Signed within a minute",
    "Signed after a minute",
    "Signed after 2 minutes",
    "Signed after 45 minutes",
    "Signed after 3 hours",
    "Signed after 3 days",
  ]);
});

it("says a time in as few letters as fit in a ring", () => {
  const times = [5, 90, 59 * 60, 3_600, 47 * 3_600, 3 * 86_400].map(inBrief);
  expect(times).toEqual(["5 s", "2 min", "59 min", "1 h", "47 h", "3 days"]);
});
