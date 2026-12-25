/**
 * Made-up bills for one person to practise on. About half of them are false: either the amount or the
 * account isn't the one the player knows. The longer they last, the harder it is to see.
 *
 * Nobody has the key to any account on these bills, and no money ever moves.
 */
import { numbersFrom } from "../rings/shapes.ts";

/** What someone asks for, or what the player knows they are owed. */
export interface Claim {
  amount: number;
  account: string;
}

export interface PracticeBill {
  payee: string;
  says: Claim;
  known: Claim;
}

const PAYEES = [
  "Baobab Print",
  "Acme Lamps",
  "Harbour Coffee",
  "Odum Woodwork",
  "Northside Web",
  "Kente House",
  "Volta Couriers",
] as const;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const ACCOUNT_LENGTH = 56;

/** How many bills in a row it takes to get to each level. */
const LEVELS = [3, 6, 10, 16] as const;
export const levelAt = (streak: number): number => LEVELS.filter((from) => streak >= from).length;

export const isFalse = ({ says, known }: PracticeBill): boolean =>
  says.amount !== known.amount || says.account !== known.account;

/** The next bill. The same game, turn and streak always give the same one. */
export function billAt(game: string, turn: number, streak: number): PracticeBill {
  const random = numbersFrom(`${game}|${turn}`);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
  const level = levelAt(streak);
  const known: Claim = {
    amount: 10 * (12 + Math.floor(random() * 900)),
    account: `G${pick([..."ABCD"])}${letters(ACCOUNT_LENGTH - 2, pick)}`,
  };
  const chance = random();
  return {
    // They take turns, so nobody sees the same one twice in a row.
    payee: PAYEES[(Math.floor(numbersFrom(game)() * PAYEES.length) + turn) % PAYEES.length]!,
    known,
    says: {
      amount: chance < 0.2 ? otherAmount(known.amount, level) : known.amount,
      account:
        chance >= 0.2 && chance < 0.5 ? lookAlike(known.account, level, pick) : known.account,
    },
  };
}

const letters = (length: number, pick: (from: string[]) => string): string =>
  Array.from({ length }, () => pick([...LETTERS])).join("");

/** Ten times as much, and later the same digits with two of them swapped. */
function otherAmount(amount: number, level: number): number {
  const digits = [...String(amount)];
  const at = digits.findIndex((digit, i) => i > 0 && digit !== "0" && digit !== digits[i - 1]);
  if (level === 0 || at < 0) return amount * 10;
  [digits[at - 1], digits[at]] = [digits[at]!, digits[at - 1]!];
  return Number(digits.join(""));
}

/** Another account, which has more and more in common with the right one. */
function lookAlike(account: string, level: number, pick: <T>(from: readonly T[]) => T): string {
  if (level < 3) {
    const start = level === 2 ? 8 : 4;
    const end = level === 0 ? 0 : start;
    return replaced(account, start, account.length - start - end, pick);
  }
  // Only one group of four in the middle, and later only one letter of it.
  const from = 4 * (2 + pick([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
  return level === 3
    ? replaced(account, from, 4, pick)
    : replaced(account, from + pick([0, 1, 2, 3]), 1, pick);
}

/** The same text with other letters from one place on. Every one of them changes. */
function replaced(
  text: string,
  from: number,
  length: number,
  pick: (from: string[]) => string,
): string {
  const others = [...text.slice(from, from + length)].map((letter) =>
    pick([...LETTERS].filter((other) => other !== letter)),
  );
  return text.slice(0, from) + others.join("") + text.slice(from + length);
}
