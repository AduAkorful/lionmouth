import type { CallReply, CallRequest, VaultView } from "@lionmouth/shared";

import { NotAVault, Refused } from "../errors.ts";
import { log } from "../log.ts";
import type { QuestionState, Reader } from "../stellar/reader.ts";
import type { Sender } from "../stellar/sender.ts";
import { Latest } from "./latest.ts";
import type { Live } from "./live.ts";
import { SHOWN, type Store } from "./store.ts";

/** A copy older than this is read again before it is shown. Vaults don't announce deposits. */
const FRESH = 15;
/** How many questions to read from Stellar at the same time. */
const AT_ONCE = 5;

export type Clock = () => number;
export const clock: Clock = () => Math.floor(Date.now() / 1000);

/** Everything the web server and the jobs do with vaults. */
export class Vaults {
  readonly #store: Store;
  readonly #reader: Reader;
  readonly #sender: Sender;
  readonly #live: Live;
  readonly #now: Clock;
  readonly #reads: Latest;

  constructor(store: Store, reader: Reader, sender: Sender, live: Live, now: Clock = clock) {
    this.#store = store;
    this.#reader = reader;
    this.#sender = sender;
    this.#live = live;
    this.#now = now;
    this.#reads = new Latest((vault) => this.#read(vault));
  }

  /** A vault as of a few seconds ago. If Stellar can't be reached, an older copy is better than none. */
  async view(vault: string): Promise<VaultView> {
    const readAt = this.#store.readAt(vault);
    if (readAt === null) {
      await this.#reader.check(vault);
      await this.refresh(vault);
    } else if (this.#now() - readAt > FRESH) {
      await this.refresh(vault).catch((error: unknown) => log("Showing an older copy", error));
    }
    this.#store.visit(vault, this.#now());
    return this.saved(vault);
  }

  /** The copy we have, without asking Stellar. */
  saved(vault: string): VaultView {
    const view = this.#store.view(vault, this.#now());
    if (!view) throw new NotAVault();
    return view;
  }

  /** Reads a vault again, and tells open pages about it. */
  refresh(vault: string): Promise<void> {
    return this.#reads.run(vault);
  }

  /** Sends a call that was signed on someone's own device. */
  async call(vault: string, request: CallRequest): Promise<CallReply> {
    // Before sending anything, make sure the address is a vault and not some other contract.
    if (this.#store.readAt(vault) === null) await this.view(vault);
    const transaction = await this.#send(vault, request);
    await this.refresh(vault).catch((error: unknown) => log("Sent, but couldn't read back", error));
    return { transaction, vault: this.saved(vault) };
  }

  async #send(vault: string, request: CallRequest): Promise<string | null> {
    if (request.type === "transaction") return this.#sender.forward(vault, request.transaction);
    const { question, signer } = request;
    const hash = Buffer.from(request.hash, "hex");
    try {
      return await this.#sender.seal(vault, question, {
        signer,
        hash,
        signature: Buffer.from(request.signature, "hex"),
        locked: new TextEncoder().encode(request.locked),
      });
    } catch (error) {
      if (!(error instanceof Refused) || error.code !== "AlreadySealed") throw error;
      // The app asks again if it never heard back. If this very answer is in, that is a success.
      const { seals } = await this.#reader.question(vault, question, [signer]);
      if (!seals.get(signer) || !hash.equals(seals.get(signer)!.hash)) throw error;
      return null;
    }
  }

  async #read(vault: string): Promise<void> {
    const state = await this.#reader.vault(vault);
    const signers = state.settings.signers.map((signer) => signer.wallet);
    const first = Math.max(1, state.latest - SHOWN + 1);
    const wanted = this.#store.unsettled(vault, first, state.latest, this.#now());
    const questions: QuestionState[] = [];
    for (let i = 0; i < wanted.length; i += AT_ONCE) {
      const some = wanted.slice(i, i + AT_ONCE);
      questions.push(
        ...(await Promise.all(some.map((id) => this.#reader.question(vault, id, signers)))),
      );
    }
    this.#store.save(vault, state, questions, this.#now());
    this.#live.changed(vault);
  }
}
