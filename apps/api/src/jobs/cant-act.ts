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

/** Everything is decided, but the token won't move the money yet, or the contract refuses the call. */
export class CantAct extends Error {
  readonly short: Trouble["short"];

  constructor(message: string, short: Trouble["short"] = null) {
    super(message);
    this.short = short;
  }
}

/** Does something that pays or calls. If that is refused, it finds out why, so that people can fix it. */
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
    const paying = action.tag === "Pay";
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
      `The payment can't go out yet. The vault holds enough, so ${payee}'s wallet probably can't receive ${asset}. Once it can, the payment goes out by itself.`,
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
    return new CantAct(`${cant}. ${code} doesn't say how much the vault holds.`);
  }
  if (held >= amount) return null;
  const [has, needs, lacks] = [held, amount, amount - held].map((n) => formatAmount(n, decimals));
  const then = paying ? "it goes out by itself" : "it is made by itself";
  return new CantAct(
    `The vault holds ${has} ${code}, and this ${what} needs ${needs}. Add ${lacks} ${code} and ${then}.`,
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
