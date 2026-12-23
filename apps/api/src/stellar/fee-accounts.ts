import type { Keypair } from "@stellar/stellar-sdk";

import { Unavailable } from "../errors.ts";
import { log } from "../log.ts";

interface Lane {
  account: Keypair | null;
}

/** The account that pays for others, and how much of its money is already spoken for. */
interface Payer {
  account: Keypair;
  promised: bigint;
}

const LONGEST_QUEUE = 100;

/**
 * The accounts that pay network fees.
 *
 * They hold test money only, have no rights over any vault, and live in memory. Each start makes new
 * ones, so there is no key to store or leak. One that runs out of money makes way for a new one.
 */
export class FeeAccounts {
  readonly #create: () => Promise<Keypair>;
  readonly #spendable: (account: Keypair) => Promise<bigint>;
  readonly #idle: Lane[];
  readonly #waiting: ((lane: Lane) => void)[] = [];
  #payer: Payer | null = null;
  #choosing: Promise<unknown> = Promise.resolve();
  #shares = 0;

  /**
   * `create` makes an account and puts money in it. `spendable` tells how much one can still pay.
   * `count` is how many of our own transactions can be under way at once.
   */
  constructor(
    create: () => Promise<Keypair>,
    spendable: (account: Keypair) => Promise<bigint>,
    count: number,
  ) {
    this.#create = create;
    this.#spendable = spendable;
    this.#idle = Array.from({ length: count }, () => ({ account: null }));
  }

  /**
   * Lends an account for a transaction of our own, which costs at most `most`. Nobody else has it until
   * `work` finishes, because Stellar handles one transaction per account at a time.
   */
  async use<T>(most: bigint, work: (account: Keypair) => Promise<T>): Promise<T> {
    const lane = await this.#take();
    try {
      lane.account = await this.#withEnough(lane.account, most);
      return await work(lane.account);
    } finally {
      const next = this.#waiting.shift();
      if (next) next(lane);
      else this.#idle.push(lane);
    }
  }

  /**
   * Lends the account that pays for transactions of others. Stellar counts those as their signer's, so
   * one account can pay for many at once, and somebody's slow transaction holds up nobody else.
   */
  async share<T>(most: bigint, work: (account: Keypair) => Promise<T>): Promise<T> {
    if (this.#shares >= LONGEST_QUEUE) throw new Unavailable("Too many calls are being sent.");
    this.#shares += 1;
    try {
      // Chosen one after the other, so that the same money isn't promised twice.
      const chosen = this.#choosing.then(() => this.#promise(most));
      this.#choosing = chosen.catch(() => {});
      const payer = await chosen;
      try {
        return await work(payer.account);
      } finally {
        payer.promised -= most;
      }
    } finally {
      this.#shares -= 1;
    }
  }

  /** Makes every account now, so the first calls don't have to wait for it. */
  async prepare(): Promise<void> {
    // Copied first, because borrowing an account takes it off the list.
    await Promise.all([...this.#idle].map(() => this.use(0n, async () => {})));
    await this.share(0n, async () => {});
  }

  async #promise(most: bigint): Promise<Payer> {
    const before = this.#payer;
    const account = await this.#withEnough(
      before?.account ?? null,
      most + (before?.promised ?? 0n),
    );
    const payer = before?.account === account ? before : { account, promised: 0n };
    payer.promised += most;
    this.#payer = payer;
    return payer;
  }

  /** The same account, or a new one if it can't pay this much any more. */
  async #withEnough(account: Keypair | null, most: bigint): Promise<Keypair> {
    if (account && (await this.#spendable(account)) >= most) return account;
    try {
      return await this.#create();
    } catch (error) {
      // Most calls cost far less than they may, so the old one is still worth a try.
      if (!account)
        throw new Unavailable("No account to pay the network fee from.", { cause: error });
      log("Couldn't replace an account that is running low", error);
      return account;
    }
  }

  #take(): Promise<Lane> | Lane {
    const lane = this.#idle.shift();
    if (lane) return lane;
    if (this.#waiting.length >= LONGEST_QUEUE) throw new Unavailable("Too many calls are waiting.");
    return new Promise((resolve) => this.#waiting.push(resolve));
  }
}
