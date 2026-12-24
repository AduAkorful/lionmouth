import { DRAND, type DrandClient } from "@lionmouth/shared";

import { log } from "../log.ts";
import type { Reader } from "../stellar/reader.ts";
import type { Sender, Sent } from "../stellar/sender.ts";
import type { DueQuestion, Store } from "../vaults/store.ts";
import { type Clock, clock, type Vaults } from "../vaults/vaults.ts";
import { answersOf, mostAlike, unlockAnswers, type Unlocked } from "./answers.ts";
import { acting } from "./cant-act.ts";
import { type Later, OnTime, STOP_FIRST } from "./on-time.ts";

/** A question can't be opened for ever, so this keeps trying quite often. */
const LONGEST_PAUSE = 5 * 60;
/** For this long, the vault settles nothing while a sealed answer is left out. */
const HEAD_START = 10 * 60;
/** How often to look at a question that can't be decided. Someone may have opened it by hand. */
const STUCK = 60 * 60;

/**
 * Opens questions when their time comes. It uses only what anyone can read: the vault, and the key
 * drand publishes.
 */
export class Opener {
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
      status: "asked",
      act: (due) => this.#open(due),
      alreadyDone: ["AlreadyDecided"],
      slow: "Opening this is taking longer than usual.",
      longestPause: LONGEST_PAUSE,
    });
  }

  async #open({ vault, id }: DueQuestion): Promise<Sent | Later | null> {
    const found = await unlockAnswers(this.#reader, this.#drand, vault, id);
    if (found.question.status.tag !== "Asked") return null;
    const later = this.#holdBack(found);
    if (later) return later;
    const { answers, settings } = found;
    const sent = await acting(
      () => this.#sender.open(vault, id, answers),
      mostAlike(answers).action,
      settings,
      this.#reader,
      vault,
    );
    log(`Opened question ${id} of ${vault} in ${sent.transaction}`);
    return sent;
  }

  /**
   * Whether an answer that can't be used keeps the vault from deciding, and until when. The vault has
   * the last word. This only avoids asking for what it would refuse, and tells people why.
   */
  #holdBack({ settings, question, answers, unusable }: Unlocked): Later | null {
    if (unusable.length === 0) return null;
    const { needed } = settings.rules;
    const { action, count: alike } = mostAlike(answers);
    // A change starts to wait even without them. Nobody may win time to give up on the question.
    if (alike >= needed && action?.tag === "Change") return null;
    const reason = `${answersOf(settings, unusable)} can't be used`;
    const it = unusable.length === 1 ? "it" : "them";
    const now = this.#now();
    if (alike < needed && alike + unusable.length >= needed) {
      return {
        at: now + STUCK,
        problem: `${reason}, and nothing can be decided without ${it}. ${STOP_FIRST.asked}`,
      };
    }
    const at = Number(question.opens_at) + HEAD_START;
    if (now >= at) return null;
    const next = alike < needed ? "" : " It then starts to wait, and any signer can stop it.";
    return {
      at,
      problem: `${reason}. Ten minutes after the opening time, this goes on without ${it}.${next}`,
    };
  }
}
