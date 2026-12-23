import { setTimeout as sleep } from "node:timers/promises";

import {
  type Action,
  type DrandClient,
  type Question,
  sealAnswer,
  type SignSentence,
} from "@lionmouth/shared";
import type { Keypair } from "@stellar/stellar-sdk";

import { Refused, Unavailable } from "../errors.ts";
import { log } from "../log.ts";
import type { Reader, VaultTerms } from "../stellar/reader.ts";
import type { Wallets } from "../stellar/wallets.ts";
import type { Clock, Vaults } from "../vaults/vaults.ts";
import { type Cast, XLM } from "./scene.ts";

/**
 * From asking to opening, in seconds. The vault wants a minute from when the question reaches it, and
 * takes no more answers half a minute before the end.
 */
export const NOTICE = 80;
const TRIES = 3;
/** What the backend calls a refusal because of who signed. */
const FORGED: ReadonlySet<string> = new Set(["WrongSignature", "NotAuthorised"]);

/** What the signers need from the rest of the backend. */
export interface Stage {
  vaults: Vaults;
  reader: Reader;
  wallets: Wallets;
  drand: DrandClient;
  now: Clock;
  /** Between two tries of the same thing, in milliseconds. */
  pause: number;
}

/** The signers of one vault, played by us. */
export class Crew {
  readonly vault: string;
  readonly cast: Cast;
  readonly #terms: VaultTerms;
  readonly #stage: Stage;

  constructor(vault: string, cast: Cast, terms: VaultTerms, stage: Stage) {
    this.vault = vault;
    this.cast = cast;
    this.#terms = terms;
    this.#stage = stage;
  }

  /** `by` is a signer's place in the list, here and below. */
  async ask(by: number, label: string): Promise<Question> {
    const key = this.#key(by);
    return this.#again(async () => {
      const { vaults, wallets, now } = this.#stage;
      const opensAt = now() + NOTICE;
      const transaction = await wallets.ask(this.vault, key, label, opensAt);
      const { vault } = await vaults.call(this.vault, { transaction });
      const asked = vault.questions.find(
        (question) => question.label === label && question.opensAt === opensAt,
      );
      if (!asked) throw new Unavailable("The new request can't be read yet.");
      return {
        id: asked.id,
        label,
        asked_by: key.publicKey(),
        opens_at: BigInt(opensAt),
        status: { tag: "Asked", values: undefined },
        answers: [],
      };
    });
  }

  /** Signs and locks an answer, and hands it in. */
  async seal(by: number, question: Question, action: Action): Promise<void> {
    await this.#again(async () => {
      if (this.#hasSealed(by, question)) return;
      await this.#seal(by, by, question, action);
    });
  }

  /** Tries to answer as one signer with the key of another. Returns Stellar's reason to refuse it. */
  async forge(by: number, as: number, question: Question, action: Action): Promise<string> {
    return this.#again(async () => {
      try {
        await this.#seal(by, as, question, action);
      } catch (error) {
        if (error instanceof Refused && FORGED.has(error.code)) return error.message;
        throw error;
      }
      throw new Error("The vault took an answer that somebody else signed.");
    });
  }

  async stop(by: number, question: number): Promise<void> {
    const { vaults, wallets } = this.#stage;
    const transaction = await wallets.stop(this.vault, this.#key(by), question);
    await vaults.call(this.vault, { transaction });
  }

  async deposit(by: number, units: bigint): Promise<void> {
    await this.#again(async () => {
      const { vaults, wallets } = this.#stage;
      const transaction = await wallets.deposit(this.vault, this.#key(by), XLM.token, units);
      await vaults.call(this.vault, { transaction });
    });
  }

  async #seal(by: number, as: number, question: Question, action: Action): Promise<void> {
    const { vaults, wallets, drand } = this.#stage;
    const { settings, payees } = this.#terms;
    const key = this.#key(by);
    const sign: SignSentence = async (sentence) => ({
      tag: "Ed25519",
      values: [key.signMessage(sentence)],
    });
    // Our own library would refuse to help a cheat, so it is told that the key is the right one.
    const signer = { ...settings.signers[as]!, key: settings.signers[by]!.key };
    const sealed = await sealAnswer({
      vault: this.vault,
      settings,
      payees,
      question,
      signer,
      action,
      sign,
      drand,
    });
    const transaction = await wallets.seal(this.vault, key, question, signer.wallet, sealed);
    await vaults.call(this.vault, { transaction });
  }

  #hasSealed(by: number, { id }: Question): boolean {
    const wallet = this.#key(by).publicKey();
    return this.#stage.vaults
      .saved(this.vault)
      .questions.some((question) => question.id === id && question.sealedBy.includes(wallet));
  }

  #key(by: number): Keypair {
    return this.cast.signers[by]!.key;
  }

  /** Signs again if something got in the way. The network can be slow, or a server a little behind. */
  async #again<T>(work: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await work();
      } catch (error) {
        if (attempt === TRIES) throw error;
        log(`Trying again in demo vault ${this.vault}`, error);
        await sleep(this.#stage.pause);
      }
    }
  }
}
