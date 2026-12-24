import {
  type Action,
  type Asset,
  formatAmount,
  type Payment,
  type Settings,
} from "@lionmouth/shared";

import { Refused } from "../errors.ts";
import type { Reader } from "../stellar/reader.ts";
import type { Trouble } from "../vaults/store.ts";

/**
 * Everything is decided, but the token won't move the money yet, the contract refuses the call, or the
 * vault can't make the change.
 */
export class CantAct extends Error {
  readonly short: Trouble["short"];

  constructor(message: string, short: Trouble["short"] = null) {
    super(message);
    this.short = short;
  }
}

/**
 * Why the vault can't make a change that enough signers want. Our own app wouldn't have let them ask for
 * most of these, but the lists may have changed since.
 */
const CANT_CHANGE: Readonly<Record<string, string>> = {
  Duplicate: "A name, an address or a key in it is taken already.",
  NameTaken: "Its name stood for another address before, and can't come to mean a new one.",
  ListFull: "That list is full.",
  PayeeNotAllowed: "A multisig can't pay itself.",
  ContractNotAllowed: "There is no contract with that address that this multisig could call.",
  UnknownPayee: "That payee isn't on the list.",
  UnknownContract: "That contract isn't on the list.",
  NotASigner: "The multisig has no signer with that name.",
  WrongNumberOfSigners: "It wouldn't leave between 3 and 15 signers.",
  WrongNumberNeeded: "That many answers can't be needed with that many signers.",
  NothingToDo: "It wouldn't change anything.",
};

/** Does something that pays, calls or changes. If that is refused, it finds out why, so people can fix it. */
export async function acting<T>(
  work: () => Promise<T>,
  action: Action | null,
  { assets }: Settings,
  reader: Reader,
  vault: string,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof Refused) || !action) throw error;
    if (action.tag === "Change") {
      const why = CANT_CHANGE[error.code];
      throw why ? new CantAct(`The multisig can't make this change. ${why}`) : error;
    }
    const paying = action.tag === "Pay";
    if (error.code === "UnknownPayee" || error.code === "UnknownContract") {
      throw new CantAct(
        paying
          ? `The payment can't go out. ${action.values[0].payee} was removed from the multisig's payees.`
          : "The call can't be made. The multisig can no longer call that contract, or pay someone it names.",
      );
    }
    if (error.code !== (paying ? "PaymentFailed" : "CallFailed")) throw error;
    const needed = total(paying ? [action.values[0]] : action.values[0].money, assets);
    const tokens = needed.map(({ asset }) => asset.token);
    const { balances } = await reader.standing(vault, tokens);
    for (const [i, { asset, amount }] of needed.entries()) {
      const flaw = flawInBalance(asset, amount, balances[i] ?? null, paying);
      if (flaw) throw flaw;
    }
    if (!paying) throw new CantAct(refusal(action.values[0].contract, error.reason));
    const [{ payee, asset }] = action.values;
    throw new CantAct(
      `The payment can't go out yet. The multisig holds enough, so ${payee}'s wallet probably can't receive ${asset}. Once it can, the payment goes out by itself.`,
    );
  }
}

/** How much leaves of each asset. */
function total(money: readonly Payment[], assets: readonly Asset[]) {
  return assets.flatMap((asset) => {
    const amounts = money.filter((one) => one.asset === asset.code).map(({ amount }) => amount);
    return amounts.length === 0 ? [] : [{ asset, amount: amounts.reduce((sum, one) => sum + one) }];
  });
}

function flawInBalance(
  { code, decimals }: Asset,
  amount: bigint,
  held: bigint | null,
  paying: boolean,
): CantAct | null {
  const what = paying ? "payment" : "call";
  if (held === null) {
    const cant = paying ? "The payment can't go out yet" : "The call can't be made yet";
    return new CantAct(`${cant}. ${code} doesn't say how much the multisig holds.`);
  }
  if (held >= amount) return null;
  const [has, needs, lacks] = [held, amount, amount - held].map((n) => formatAmount(n, decimals));
  const then = paying ? "it goes out by itself" : "it is made by itself";
  return new CantAct(
    `The multisig holds ${has} ${code}, and this ${what} needs ${needs}. Add ${lacks} ${code} and ${then}.`,
    { asset: code, amount: (amount - held).toString() },
  );
}

/** `reason` is the first error of the test run, which is the contract's own. */
function refusal(contract: string, reason: string | null): string {
  const again = `It is made by itself once ${contract} accepts it.`;
  if (reason?.startsWith("Auth,")) {
    return `The call can't be made. It asks for money or an approval that the answers don't name.`;
  }
  const own = /^Contract, #(\d+)$/.exec(reason ?? "")?.[1];
  const why = own === undefined ? "" : `, with its own error ${own}`;
  return `The call can't be made yet. ${contract} refuses it${why}. ${again}`;
}
