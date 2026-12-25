/**
 * Fire drills: practice requests that show whether every signer can be reached, still has their key, and
 * checks what they sign.
 *
 * Each signer gets a practice bill of their own. About half of the bills are false: they have the right
 * name on them, and somebody else's account. Nobody hands the bills out. Each one follows from the
 * vault, the request and the signer, so every browser works out the same ones and can judge the result
 * by itself.
 *
 * INVARIANT: no two signers of a drill can give the same right answer. So nothing matches, and the
 * vault pays nobody. The last four bits of each amount say whose it is, because a vault has at most 15
 * signers. The amounts are tiny all the same.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";

import type { ActionView } from "./api.js";

/** What every drill is called. This is how the app and the backend know one. */
export const DRILL = "Fire drill";
export const isDrill = ({ label }: { label: string }): boolean => label === DRILL;

/** No bill in a drill asks for as much as this, in the asset's smallest unit. */
export const DRILL_LIMIT = 10_000n;

/** Whose bill it is, and in which drill. */
export interface DrillSeat {
  vault: string;
  question: number;
  wallet: string;
}

export interface DrillBill {
  payee: string;
  /** Where the bill wants the money. It looks like the payee's own account, even if it isn't. */
  account: string;
  amount: bigint;
  isFalse: boolean;
}

/** What a signer did with their bill. */
export type DrillVerdict =
  /** It was real, and they paid it. */
  | "paid"
  /** It was false, and they said so. */
  | "spotted"
  /** It was false, and they paid it. */
  | "fooled"
  /** It was real, and they said it was false. */
  | "mistrusted"
  /** They signed something that has nothing to do with their bill. */
  | "wrong";

const SEATS = 16n;
/** Amounts are this many times 16 at least, so none of them can be mistaken for "it is false". */
const LEAST = 64;
const SPREAD = 560;
/** How much of a look-alike account is the same at each end. People tend to check no more than that. */
const ALIKE = 4;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const randomFor = ({ vault, question, wallet }: DrillSeat, part: string): Uint8Array =>
  sha256(utf8ToBytes(`Lionmouth fire drill, ${part}: ${vault} ${question} ${wallet}`));

function fateOf(seat: DrillSeat) {
  const [high, low, coin, pick] = randomFor(seat, "bill") as unknown as number[];
  return {
    share: BigInt(LEAST + ((high! * 256 + low!) % SPREAD)),
    isFalse: coin! % 2 === 1,
    pick: pick!,
  };
}

/** A signer's practice bill. `index` is their place among the vault's signers. */
export function billFor(
  seat: DrillSeat,
  index: number,
  payees: readonly { name: string; wallet: string }[],
): DrillBill {
  const { share, isFalse, pick } = fateOf(seat);
  const { name, wallet } = payees[pick % payees.length]!;
  return {
    payee: name,
    account: isFalse ? lookAlike(wallet, seat) : wallet,
    amount: share * SEATS + BigInt(index),
    isFalse,
  };
}

/** What to sign for "this bill is false". A vault only takes amounts above zero. */
export const falseBillAmount = (index: number): bigint => BigInt(index) + 1n;

export function verdictOf(seat: DrillSeat, answer: ActionView): DrillVerdict {
  if (answer.kind !== "pay") return "wrong";
  const { share, isFalse } = fateOf(seat);
  const said = BigInt(answer.amount) / SEATS;
  if (said === 0n) return isFalse ? "spotted" : "mistrusted";
  if (said === share) return isFalse ? "fooled" : "paid";
  return "wrong";
}

export const hasPassed = (verdict: DrillVerdict): boolean =>
  verdict === "paid" || verdict === "spotted";

/** An account that begins and ends like this one. Nobody has the key to it. */
function lookAlike(account: string, seat: DrillSeat): string {
  const random = [...randomFor(seat, "account"), ...randomFor(seat, "more of it")];
  const middle = random.slice(0, account.length - 2 * ALIKE);
  return (
    account.slice(0, ALIKE) +
    middle.map((byte) => LETTERS[byte % LETTERS.length]).join("") +
    account.slice(-ALIKE)
  );
}
