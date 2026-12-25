import { setTimeout as sleep } from "node:timers/promises";

import {
  ASSETS,
  type CallReply,
  type CallRequest,
  type VaultView,
  type WalletView,
} from "@lionmouth/shared";

import { NotAVault, Unavailable } from "../errors.ts";
import { log } from "../log.ts";
import type { QuestionState, Reader } from "../stellar/reader.ts";
import type { Sender } from "../stellar/sender.ts";
import { Latest } from "./latest.ts";
import type { Live } from "./live.ts";
import { sameSigners, type SavedTerms, savedTerms, SHOWN, type Store } from "./store.ts";

/** A copy older than this is read again before it is shown. Vaults don't announce deposits. */
const FRESH = 15;
/** How many questions to read from Stellar at the same time. */
const AT_ONCE = 5;
/** How many vaults one look at someone's list may read again. The next look takes the next ones. */
const CATCH_UP = 10;
/** If the last look at what the vaults announced is older than this, we may have missed something. */
const HEARD_LATELY = 30;
/** A question can still change for this long after it opens, not counting its wait. */
const LONGEST_LIFE = 2 * 86_400;
/** The longest time between asking a question and its opening. */
const LONGEST_NOTICE = 14 * 86_400;
/** The most questions to read when we meet a vault. */
const MOST = 500;
/** The most older questions to read while someone waits for a vault's records. */
const OLDER = 250;
/** How often to look for something that Stellar already told us happened. */
const LOOKS = 15;

/** Every question, for SQLite. */
const ALL = -1;

/** In milliseconds. */
export interface Waits {
  /** How long someone waits for a fresh copy, if there is an older one to show. */
  patience: number;
  /** Between two looks at something that Stellar's servers don't have yet. */
  pause: number;
}
const WAITS: Waits = { patience: 2_000, pause: 1_000 };

export type Clock = () => number;
export const clock: Clock = () => Math.floor(Date.now() / 1000);

/** Everything the web server and the jobs do with vaults. */
export class Vaults {
  readonly #store: Store;
  readonly #reader: Reader;
  readonly #sender: Sender;
  readonly #live: Live;
  readonly #now: Clock;
  readonly #waits: Waits;
  readonly #reads: Latest;
  readonly #olderReads: Latest;
  /** When we last heard everything the followed vaults had announced. */
  #heardAt = 0;

  constructor(
    store: Store,
    reader: Reader,
    sender: Sender,
    live: Live,
    now: Clock = clock,
    waits = WAITS,
  ) {
    this.#store = store;
    this.#reader = reader;
    this.#sender = sender;
    this.#live = live;
    this.#now = now;
    this.#waits = waits;
    this.#reads = new Latest((vault) => this.#read(vault));
    this.#olderReads = new Latest((vault) => this.#readOlder(vault));
  }

  /** A vault as of a few seconds ago. If Stellar is slow or silent, an older copy is better than none. */
  async view(vault: string): Promise<VaultView> {
    const readAt = this.#store.readAt(vault);
    if (readAt === null) {
      await this.#reader.check(vault);
      await this.refresh(vault);
    } else if (this.#now() - readAt > FRESH) {
      await this.#forAWhile([vault]);
    }
    this.#store.visit(vault, this.#now());
    return this.saved(vault);
  }

  /**
   * The vaults we know that belong to a wallet. Older copies are read again, but only a few at a time
   * and without keeping anyone waiting for long. Whatever comes in later is there the next time.
   */
  async ofWallet(wallet: string): Promise<WalletView> {
    await this.#forAWhile(this.#store.stale(wallet, this.#now() - FRESH, CATCH_UP));
    return { vaults: this.#store.summaries(wallet, this.#now()) };
  }

  /** The copy we have, without asking Stellar. */
  saved(vault: string): VaultView {
    const view = this.#store.view(vault, this.#now());
    if (!view) throw new NotAVault();
    return view;
  }

  /**
   * A vault with every question it was ever asked. Those from before we met it are read first. It is
   * all of them or none, because records with a gap that nobody mentions are worse than no records.
   */
  async withAll(vault: string): Promise<VaultView> {
    await this.view(vault);
    await this.#olderReads.run(vault);
    if (this.#store.missing(vault).length > 0) {
      throw new Unavailable(
        "This multisig has a long past, and Lionmouth is still reading it from Stellar. Please try again in a minute.",
      );
    }
    return this.#store.view(vault, this.#now(), ALL)!;
  }

  /** Reads a vault again, and tells open pages about it. */
  refresh(vault: string): Promise<void> {
    return this.#reads.run(vault);
  }

  /** The watcher says so after each look at what the followed vaults announced. */
  heardEverything(): void {
    this.#heardAt = this.#now();
  }

  /** Sends what a signer's own wallet signed. The reply has the vault as it is after that. */
  async call(vault: string, { transaction: signed }: CallRequest): Promise<CallReply> {
    // Before sending anything, make sure the address is a vault and not some other contract.
    if (this.#store.readAt(vault) === null) await this.view(vault);
    const tokens = this.#store.terms(vault)!.assets.map(({ token }) => token);
    const { transaction, ledger, question } = await this.#sender.forward(vault, tokens, signed);
    await this.catchUp(vault, question, ledger).catch((error: unknown) =>
      log("Sent, but couldn't read back", error),
    );
    return { transaction, vault: this.saved(vault) };
  }

  /**
   * Reads a vault until the copy has what happened in this ledger, to this question if it is about an
   * older one. The server we ask can be a little behind the one that told us.
   */
  async catchUp(vault: string, question: number | null, ledger: number): Promise<void> {
    if (question !== null) this.#store.expect(vault, question, ledger);
    for (let look = 1; ; look += 1) {
      await this.refresh(vault);
      if (this.#store.isAsNewAs(vault, ledger)) return;
      if (look === LOOKS) throw new Unavailable("Stellar's servers are behind.");
      await sleep(this.#waits.pause);
    }
  }

  /** Reads these vaults again, and stops waiting for it when it takes too long. */
  async #forAWhile(vaults: readonly string[]): Promise<void> {
    const reads = vaults.map((vault) =>
      this.refresh(vault).catch((error: unknown) => log("Showing an older copy", error)),
    );
    const enough = sleep(this.#waits.patience, undefined, { ref: false });
    await Promise.race([Promise.all(reads), enough]);
  }

  async #read(vault: string): Promise<void> {
    const reading = this.#reader.terms(vault);
    const before = this.#store.terms(vault);
    // Its assets can't change, so they are checked once.
    const { assets } = before ?? checkAssets(savedTerms(await reading));
    const [read, standing, change] = await Promise.all([
      reading,
      this.#reader.standing(
        vault,
        assets.map(({ token }) => token),
      ),
      before ? null : this.#lastChange(vault),
    ]);
    const terms = savedTerms(read);
    // The server may be behind and still name the signers of a moment ago, so ask for the answers of
    // both. Questions are read after the signers, so none can have an answer by someone newer.
    const wallets = [...new Set([...walletsOf(terms), ...(before ? walletsOf(before) : [])])];
    const newSigners = before !== null && !sameSigners(before, terms);
    const questions = [
      ...(await this.#readAgain(vault, wallets, newSigners)),
      ...(await this.#readNew(vault, wallets, terms.wait, standing.latest)),
    ];
    const ledger = Math.min(read.ledger, standing.ledger);
    // An older reading could miss that the signers we have just read are new.
    const lastChange = change && change.ledger >= read.ledger ? change.question : null;
    this.#store.save(vault, terms, { ...standing, ledger }, questions, this.#now(), lastChange);
    this.#live.changed(vault);
  }

  /**
   * When a vault's signers became who they are, or null if we can't tell. Then its older requests
   * don't say how they were signed, which is no reason to show nothing of the vault.
   */
  #lastChange(vault: string): Promise<{ question: number; ledger: number } | null> {
    return this.#reader.lastChange(vault).catch((error: unknown) => {
      log("Couldn't read when the signers last changed", error);
      return null;
    });
  }

  /**
   * The questions we have that changed, or that may have because we weren't listening. New signers call
   * off every open question, and the vault announces that only once.
   */
  #readAgain(vault: string, wallets: string[], newSigners: boolean): Promise<QuestionState[]> {
    const now = this.#now();
    const listening = now - this.#heardAt <= HEARD_LATELY;
    const ids = this.#store.outdated(vault, now, newSigners || !listening);
    return this.#questions(vault, wallets, ids);
  }

  /**
   * The questions we don't have, from the newest back to where none can still change. Questions are
   * numbered in the order they were asked, so one that opened long enough ago says that all before it
   * are over too.
   */
  async #readNew(
    vault: string,
    wallets: string[],
    wait: number,
    latest: number,
  ): Promise<QuestionState[]> {
    const over = this.#now() - LONGEST_NOTICE - wait - LONGEST_LIFE;
    const seen = this.#store.seen(vault);
    const found: QuestionState[] = [];
    for (let id = latest; id > seen; id -= AT_ONCE) {
      const ids = Array.from({ length: Math.min(AT_ONCE, id - seen) }, (_, i) => id - i);
      const some = await this.#questions(vault, wallets, ids);
      found.push(...some);
      const longOver = some.some(({ question }) => Number(question.opens_at) < over);
      if (found.length >= SHOWN && longOver) break;
      if (found.length >= MOST) {
        log(`Multisig ${vault} has more than ${MOST} recent questions, so older ones are left out`);
        break;
      }
    }
    return found;
  }

  /** Questions from before we met a vault. Their sealed answers are gone, so nobody asks for those. */
  async #readOlder(vault: string): Promise<void> {
    const ids = this.#store.missing(vault).slice(0, OLDER);
    this.#store.addOlder(vault, await this.#questions(vault, [], ids), this.#now());
  }

  async #questions(
    vault: string,
    wallets: readonly string[],
    ids: readonly number[],
  ): Promise<QuestionState[]> {
    const found: QuestionState[] = [];
    for (let i = 0; i < ids.length; i += AT_ONCE) {
      const some = ids.slice(i, i + AT_ONCE);
      found.push(
        ...(await Promise.all(some.map((id) => this.#reader.question(vault, id, wallets)))),
      );
    }
    return found;
  }
}

const walletsOf = ({ signers }: SavedTerms) => signers.map(({ wallet }) => wallet);

/** A vault takes any token under any code, so someone could make one with a worthless "USDC". */
function checkAssets(terms: SavedTerms): SavedTerms {
  for (const { code, token } of terms.assets) {
    if (ASSETS.some((known) => known.code === code && known.token === token)) continue;
    throw new NotAVault(
      `What this multisig calls ${code} isn't an asset that Lionmouth knows. Don't put any money in this multisig.`,
    );
  }
  return terms;
}
