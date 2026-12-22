import type { Keypair } from "@stellar/stellar-sdk";

import { Unavailable } from "../errors.ts";

interface Lane {
  account: Keypair | null;
}

const LONGEST_QUEUE = 100;

/**
 * The accounts that pay network fees. They take turns, because Stellar handles one transaction per
 * account at a time.
 *
 * They hold test money only, have no rights over any vault, and live in memory. Each start makes new
 * ones, so there is no key to store or leak.
 */
export class FeeAccounts {
  readonly #create: () => Promise<Keypair>;
  readonly #idle: Lane[];
  readonly #waiting: ((lane: Lane) => void)[] = [];

  /** `create` makes an account and puts money in it. */
  constructor(create: () => Promise<Keypair>, count: number) {
    this.#create = create;
    this.#idle = Array.from({ length: count }, () => ({ account: null }));
  }

  /** Lends an account to `work` until it finishes, waiting for a free one if needed. */
  async use<T>(work: (account: Keypair) => Promise<T>): Promise<T> {
    const lane = await this.#take();
    try {
      lane.account ??= await this.#create().catch((error: unknown) => {
        throw new Unavailable("No account to pay the network fee from.", { cause: error });
      });
      return await work(lane.account);
    } finally {
      const next = this.#waiting.shift();
      if (next) next(lane);
      else this.#idle.push(lane);
    }
  }

  /** Makes every account now, so the first calls don't have to wait for it. */
  async prepare(): Promise<void> {
    // Copied first, because borrowing an account takes it off the list.
    await Promise.all([...this.#idle].map(() => this.use(async () => {})));
  }

  #take(): Promise<Lane> | Lane {
    const lane = this.#idle.shift();
    if (lane) return lane;
    if (this.#waiting.length >= LONGEST_QUEUE) throw new Unavailable("Too many calls are waiting.");
    return new Promise((resolve) => this.#waiting.push(resolve));
  }
}
