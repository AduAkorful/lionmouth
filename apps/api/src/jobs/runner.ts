import { DRAND, type DrandClient } from "@lionmouth/shared";

import { log } from "../log.ts";
import type { Reader } from "../stellar/reader.ts";
import type { Sender, Sent } from "../stellar/sender.ts";
import type { DueQuestion, Store } from "../vaults/store.ts";
import { type Clock, clock, type Vaults } from "../vaults/vaults.ts";
import { answersOf, mostAlike, unlockAnswers } from "./answers.ts";
import { acting } from "./cant-act.ts";
import { type Later, OnTime } from "./on-time.ts";

/** There is a day to do it, so what can't be done yet is tried ever less often. */
const LONGEST_PAUSE = 60 * 60;

/**
 * Looks after decisions that wait. It adds answers that were left out, and acts on them once the wait
 * is over, unless a signer stopped it.
 */
export class Runner {
  readonly #reader: Reader;
  readonly #sender: Sender;
  readonly #drand: DrandClient;
  readonly #now: Clock;
  readonly onTime: OnTime;

  constructor(
    store: Store,
    reader: Reader,
    sender: Sender,
    vaults: Vaults,
    drand: DrandClient = DRAND,
    now: Clock = clock,
  ) {
    this.#reader = reader;
    this.#sender = sender;
    this.#drand = drand;
    this.#now = now;
    this.onTime = new OnTime(store, vaults, now, {
      status: "waiting",
      act: (due) => this.#lookAfter(due),
      alreadyDone: ["NotWaiting", "AlreadyDecided"],
      slow: "Doing this is taking longer than usual.",
      longestPause: LONGEST_PAUSE,
    });
  }

  async #lookAfter({ vault, id }: DueQuestion): Promise<Sent | Later | null> {
    const { question } = await this.#reader.question(vault, id, []);
    if (question.status.tag !== "Waiting") return null;
    const [action, until] = question.status.values;
    if (this.#now() < Number(until)) return this.#addMissing(vault, id, Number(until));
    const { settings } = await this.#reader.terms(vault);
    const sent = await acting(
      () => this.#sender.run(vault, id),
      action,
      settings,
      this.#reader,
      vault,
    );
    log(`Acted on question ${id} of ${vault} in ${sent.transaction}`);
    return sent;
  }

  /**
   * Anyone can open a question and leave answers out. The signers should see all of them before they
   * decide whether to stop it, and if every signer agreed after all, it goes through at once. A change
   * waits all the same.
   *
   * It warns if answers that nobody can use yet could still do the same.
   */
  async #addMissing(vault: string, id: number, until: number): Promise<Later> {
    const found = await unlockAnswers(this.#reader, this.#drand, vault, id);
    const { settings, question, answers, unusable } = found;
    const shown = new Set(question.answers.map(({ signer }) => signer));
    const missing = answers.filter(({ signer }) => !shown.has(signer));
    const all = [...question.answers, ...missing];
    if (missing.length > 0) {
      const { transaction } = await acting(
        () => this.#sender.open(vault, id, all),
        mostAlike(all).action,
        settings,
        this.#reader,
        vault,
      );
      log(`Added ${missing.length} answers to question ${id} of ${vault} in ${transaction}`);
    }
    const hidden = unusable.filter((wallet) => !shown.has(wallet));
    const everyone = all.length + hidden.length === settings.signers.length;
    const { action, count: alike } = mostAlike(all);
    const canHurry = everyone && alike === all.length && action?.tag !== "Change";
    if (hidden.length === 0 || !canHurry) return { at: until, problem: null };
    const appears = hidden.length === 1 ? "it turns up and agrees" : "they turn up and agree";
    return {
      at: until,
      problem:
        `${answersOf(settings, hidden)} can't be used. If ${appears} with the others, this is ` +
        "done at once, without waiting any longer. Until then, any signer can stop it.",
    };
  }
}
