import { NotYet } from "@lionmouth/shared";

import { Refused } from "../errors.ts";
import { log } from "../log.ts";
import type { Sent } from "../stellar/sender.ts";
import type { DueQuestion, DueStatus, Store, Trouble } from "../vaults/store.ts";
import type { Clock, Vaults } from "../vaults/vaults.ts";
import { CantAct } from "./cant-act.ts";

/** How many questions to work on at once, and how many of one vault. */
const AT_ONCE = 6;
const PER_VAULT = 2;
/** After this many tries, tell people that something is in the way. */
const PATIENCE = 3;
/** Whatever went wrong before, it is tried at least once more this long before the end. */
const LAST_CHANCE = 5 * 60;
/** From then on it is tried this often. */
const LAST_PAUSE = 60;

/**
 * Whatever is in the way now can be gone an hour later. If the signers asked again without stopping
 * this one first, it could happen twice.
 */
export const STOP_FIRST: Record<DueStatus, string> = {
  asked:
    "This can still go through until it expires. Stop it before you ask again: any signer can, from ten minutes after the opening time.",
  waiting:
    "This can still go through until it expires. Stop it before you ask again: any signer can.",
};

/** There is nothing to do before `at`. The problem, if there is one, is for the vault's page. */
export interface Later {
  at: number;
  problem: string | null;
}

export interface Task {
  /** The questions that need it. */
  status: DueStatus;
  /**
   * Looks at the vault first, and does what is still to be done. Null means that somebody else already
   * did it.
   */
  act(due: DueQuestion): Promise<Sent | Later | null>;
  /** The vault's refusals if someone else did it first, which is just as good. */
  alreadyDone: readonly string[];
  /** What to tell people once it takes long. */
  slow: string;
  /** In seconds. */
  longestPause: number;
}

/**
 * Does a task for each question when its time comes. If that fails, it tries again, less and less
 * often.
 *
 * It keeps nothing it would need after a crash, because the vault itself says what is still
 * undecided and refuses to decide anything twice.
 */
export class OnTime {
  readonly #store: Store;
  readonly #vaults: Vaults;
  readonly #now: Clock;
  readonly #task: Task;
  /** What is being worked on, by vault and then by question. */
  readonly #busy = new Map<string, Map<number, Promise<void>>>();

  constructor(store: Store, vaults: Vaults, now: Clock, task: Task) {
    this.#store = store;
    this.#vaults = vaults;
    this.#now = now;
    this.#task = task;
  }

  /** Starts on what is due, as far as there is room. A slow one holds up nobody but its own vault. */
  look(): void {
    let room = AT_ONCE - this.#working().length;
    if (room <= 0) return;
    // Those that are being worked on are still due, so there must be room for them in the list.
    const due = this.#store.due(this.#task.status, this.#now(), 2 * PER_VAULT, 4 * AT_ONCE);
    for (const question of due) {
      const busy = this.#busy.get(question.vault) ?? new Map<number, Promise<void>>();
      if (room === 0 || busy.size >= PER_VAULT || busy.has(question.id)) continue;
      const done = this.#try(question).finally(() => {
        busy.delete(question.id);
        if (busy.size === 0) this.#busy.delete(question.vault);
      });
      this.#busy.set(question.vault, busy.set(question.id, done));
      room -= 1;
    }
  }

  /** Waits for everything that was started. */
  async finish(): Promise<void> {
    await Promise.all(this.#working());
  }

  #working(): Promise<void>[] {
    return [...this.#busy.values()].flatMap((busy) => [...busy.values()]);
  }

  async #try(due: DueQuestion): Promise<void> {
    try {
      const result = await this.#task.act(due);
      if (result && "ledger" in result) {
        await this.#vaults.catchUp(due.vault, due.id, result.ledger);
        return;
      }
      if (result?.problem) log(`Question ${due.id} of ${due.vault} has to wait: ${result.problem}`);
      if (result) this.#store.lookAgain(due, result.at, { problem: result.problem, short: null });
    } catch (error) {
      if (error instanceof NotYet) {
        this.#store.lookAgain(due, this.#now() + 1, { problem: null, short: null });
        return;
      }
      this.#postpone(due, error);
    }
    await this.#vaults
      .refresh(due.vault)
      .catch((error: unknown) => log("Couldn't read back", error));
  }

  #postpone(due: DueQuestion, error: unknown): void {
    if (error instanceof Refused && this.#task.alreadyDone.includes(error.code)) return;
    log(`Question ${due.id} of ${due.vault} has to wait`, error);

    const trouble = this.#explain(due, error);
    const now = this.#now();
    const at = now + Math.min(2 ** (due.tries + 1), this.#task.longestPause);
    const { waitsUntil, expiresAt } = due;
    // Whatever goes wrong during the wait, it is due when that ends.
    if (waitsUntil !== null && now < waitsUntil && at >= waitsUntil) {
      this.#store.lookAgain(due, waitsUntil, trouble);
      return;
    }
    const latest = Math.max(expiresAt - LAST_CHANCE, now + LAST_PAUSE);
    this.#store.tryAgain(due, Math.min(at, latest), trouble);
  }

  #explain({ status, waitsUntil, tries }: DueQuestion, error: unknown): Trouble {
    if (error instanceof CantAct) {
      return { problem: `${error.message} ${STOP_FIRST[status]}`, short: error.short };
    }
    const waiting = waitsUntil !== null && this.#now() < waitsUntil;
    const late = tries >= PATIENCE && !waiting;
    return { problem: late ? `${this.#task.slow} ${STOP_FIRST[status]}` : null, short: null };
  }
}
