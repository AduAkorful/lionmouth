import { DRAND, type DrandClient, openAnswers } from "@lionmouth/shared";

import { Refused } from "../errors.ts";
import { log } from "../log.ts";
import type { Reader } from "../stellar/reader.ts";
import type { Sender } from "../stellar/sender.ts";
import type { DueQuestion, Store } from "../vaults/store.ts";
import { type Clock, clock, type Vaults } from "../vaults/vaults.ts";

const AT_ONCE = 5;
const LONGEST_PAUSE = 5 * 60;
/** After this many tries, tell people that something is in the way. */
const PATIENCE = 3;

/**
 * Opens questions when their time comes.
 *
 * It uses only what anyone can read: the vault, and the key drand publishes. It keeps nothing it
 * would need after a crash, because the vault itself says what is still undecided and refuses to
 * decide anything twice.
 */
export class Opener {
  readonly #store: Store;
  readonly #reader: Reader;
  readonly #sender: Sender;
  readonly #vaults: Vaults;
  readonly #drand: DrandClient;
  readonly #now: Clock;

  constructor(
    store: Store,
    reader: Reader,
    sender: Sender,
    vaults: Vaults,
    drand: DrandClient = DRAND,
    now: Clock = clock,
  ) {
    this.#store = store;
    this.#reader = reader;
    this.#sender = sender;
    this.#vaults = vaults;
    this.#drand = drand;
    this.#now = now;
  }

  async tick(): Promise<void> {
    const due = this.#store.due(this.#now(), AT_ONCE);
    await Promise.all(due.map((question) => this.#open(question)));
  }

  async #open(due: DueQuestion): Promise<void> {
    const { vault, id } = due;
    let lastCall = 0;
    try {
      const { settings, payees } = await this.#reader.vault(vault);
      const signers = settings.signers.map((signer) => signer.wallet);
      const { question, seals } = await this.#reader.question(vault, id, signers);
      lastCall = Number(question.opens_at + settings.rules.wait);
      if (question.status.tag === "Asked") {
        const input = { vault, settings, payees, question, seals, drand: this.#drand };
        const { answers } = await openAnswers(input);
        const transaction = await this.#sender.open(vault, id, answers);
        log(`Opened question ${id} of ${vault} in ${transaction}`);
      }
    } catch (error) {
      this.#postpone(due, error, lastCall);
    }
    await this.#vaults.refresh(vault).catch((error: unknown) => log("Couldn't read back", error));
  }

  #postpone(due: DueQuestion, error: unknown, lastCall: number): void {
    const now = this.#now();
    const pause = Math.min(2 ** (due.tries + 1), LONGEST_PAUSE);
    const code = error instanceof Refused ? error.code : null;
    // Someone else opened it first, which is just as good.
    if (code === "AlreadyDecided") return;
    if (code === "AnswersMissing" && now < lastCall) {
      this.#store.tryAgain(
        due,
        lastCall,
        "An answer couldn't be unlocked, and it could still change the result. Its signer can open it by hand.",
      );
    } else if (code === "PaymentFailed") {
      this.#store.tryAgain(due, now + pause, (error as Refused).message);
    } else {
      const problem = due.tries >= PATIENCE ? "Opening this is taking longer than usual." : null;
      this.#store.tryAgain(due, now + pause, problem);
    }
    log(`Couldn't open question ${due.id} of ${due.vault}`, error);
  }
}
