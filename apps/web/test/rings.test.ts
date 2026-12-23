import { describe, expect, it } from "vitest";

import { peopleOf } from "../src/data/people.ts";
import { moneyOf } from "../src/data/words.ts";
import { decide, demoQuestion, usdc, VAULT } from "../src/landing/demo-question.ts";
import { BLANK, POINTS, sealed, shapeOf, woven } from "../src/rings/shapes.ts";
import { partsOf } from "../src/vault/question-parts.ts";

const people = peopleOf(
  ["ama", "kofi", "esi"].map((wallet) => ({ name: wallet, wallet })),
  "kofi",
);

describe("shapes", () => {
  it("are the same for the same answer, and different for another", () => {
    const again = Float32Array.from(shapeOf(woven("a|5000")));
    expect(shapeOf(woven("a|5000"))).toEqual(again);
    expect(shapeOf(woven("a|50000"))).not.toEqual(again);
  });

  it("stay inside their gap, whatever they are drawn from", () => {
    for (const name of [
      BLANK,
      woven("x"),
      ...Array.from({ length: 20 }, (_, i) => sealed(`${i}`)),
    ]) {
      const shape = shapeOf(name);
      expect(shape.length).toBe(POINTS * 2);
      const heights = shape.filter((_, i) => i % 2 === 0);
      expect(Math.min(...heights)).toBeGreaterThan(0.3);
      expect(Math.max(...heights)).toBeLessThan(1.1);
    }
  });
});

describe("what a ring gives away", () => {
  it("nothing about a sealed answer, and nothing while someone else is typing", () => {
    const question = demoQuestion({ sealedBy: ["ama"] });
    const kinds = partsOf("v", question, people).map(({ shape }) => shape.kind);
    expect(kinds).toEqual(["sealed", "blank", "blank"]);
  });

  it("that an answer couldn't be opened, and not what might have been in it", () => {
    const question = demoQuestion({
      status: "waiting",
      sealedBy: ["ama", "kofi"],
      action: usdc("Acme", "5000"),
      answers: [{ signer: "ama", action: usdc("Acme", "5000") }],
    });
    const kinds = partsOf("v", question, people).map(({ shape }) => shape.kind);
    expect(kinds).toEqual(["woven", "sealed", "blank"]);
  });

  it("the same weave for matching answers only", () => {
    const question = decide([
      { signer: "ama", action: usdc("Acme", "5000") },
      { signer: "kofi", action: usdc("Acme", "5000") },
      { signer: "esi", action: usdc("Acme", "50000") },
    ]);
    const [ama, kofi, esi] = partsOf("v", question, people).map(({ shape }) => shape);
    expect(kofi).toEqual(ama);
    expect(esi).not.toEqual(ama);
  });
});

describe("the demo on the front page", () => {
  const answers = (...amounts: string[]) =>
    amounts.map((amount, i) => ({ signer: people[i]!.wallet!, action: usdc("Acme", amount) }));

  it("counts like the vault: all, enough, or too few", () => {
    const five = usdc("Acme", "5");
    expect(decide(answers("5", "5", "5"))).toMatchObject({ status: "done", action: five });
    expect(decide(answers("5", "9", "5"))).toMatchObject({ status: "waiting", action: five });
    expect(decide(answers("5", "6", "7"))).toMatchObject({ status: "no-match", action: null });
  });

  it("shows every amount somebody can type, to the cent", () => {
    for (let cents = 1; cents < 10_000; cents += 1) {
      const typed = (cents / 100).toFixed(2);
      expect(moneyOf(usdc("Acme", typed), VAULT.assets)).toBe(`${Number(typed)} USDC`);
    }
  });
});
