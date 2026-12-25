import { StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { billAt, isFalse, levelAt } from "../src/practice/bills.ts";

const TURNS = 400;
const LENGTHS = [0, 3, 6, 10, 16];
const billsAt = (streak: number) =>
  Array.from({ length: TURNS }, (_, turn) => billAt("a game", turn, streak));
const differing = (a: string, b: string) => [...a].filter((letter, i) => letter !== b[i]).length;

describe("practice bills", () => {
  it("are the same for the same game and turn, and name someone else each turn", () => {
    expect(billAt("one", 4, 0)).toEqual(billAt("one", 4, 0));
    expect(billAt("one", 4, 0)).not.toEqual(billAt("two", 4, 0));
    const names = billsAt(0).map(({ payee }) => payee);
    expect(names.some((name, i) => name === names[i + 1])).toBe(false);
  });

  it.each(LENGTHS)("are false about half of the time after %i in a row", (streak) => {
    const share = billsAt(streak).filter(isFalse).length / TURNS;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  it.each(LENGTHS)("differ from the notes in one thing at most after %i in a row", (streak) => {
    for (const bill of billsAt(streak)) {
      const { says, known } = bill;
      const flaws = [says.amount !== known.amount, says.account !== known.account];
      expect(flaws.filter(Boolean)).toHaveLength(isFalse(bill) ? 1 : 0);
      expect(says.account).toMatch(/^G[A-D][A-Z2-7]{54}$/);
      expect(Number.isInteger(says.amount) && says.amount > 0).toBe(true);
    }
  });

  it("get harder: a false account has more and more in common with the right one", () => {
    const most = LENGTHS.map((streak) =>
      Math.max(...billsAt(streak).map(({ says, known }) => differing(says.account, known.account))),
    );
    expect(LENGTHS.map(levelAt)).toEqual([0, 1, 2, 3, 4]);
    expect(most).toEqual([52, 48, 40, 4, 1]);
    // From the second level on, a glance at both ends isn't enough.
    for (const { says, known } of LENGTHS.slice(1).flatMap(billsAt)) {
      expect(says.account.slice(0, 4)).toBe(known.account.slice(0, 4));
      expect(says.account.slice(-4)).toBe(known.account.slice(-4));
    }
  });

  it("never name an account that a wallet would take", () => {
    for (const { says, known } of LENGTHS.flatMap(billsAt)) {
      expect(StrKey.isValidEd25519PublicKey(says.account)).toBe(false);
      expect(StrKey.isValidEd25519PublicKey(known.account)).toBe(false);
    }
  });
});
