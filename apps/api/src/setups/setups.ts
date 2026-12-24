import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import {
  checkTerms,
  hasJoined,
  type JoinRequest,
  provenKey,
  type SetupReply,
  type SetupTerms,
  type SetupView,
} from "@lionmouth/shared";

import { NoSetup, NotAVault, NotYours, Refused, Unavailable } from "../errors.ts";
import { log } from "../log.ts";
import type { NewVault } from "../stellar/network.ts";
import type { Reader } from "../stellar/reader.ts";
import type { Sender } from "../stellar/sender.ts";
import { type Clock, clock, type Vaults } from "../vaults/vaults.ts";
import { isAsAgreed, newVault } from "./agreed.ts";
import type { SetupStore } from "./setup-store.ts";

/** Unfinished setups are deleted after 30 days. */
const LIFE = 30 * 86_400;
/** Our clock and Stellar's can differ, and its servers can be a little behind. */
const MARGIN = 30;
/** How often to look for a vault that was just created before leaving it for later. */
const LOOKS = 5;

/**
 * Vaults before they exist: someone proposes the terms, each signer signs them, and then the vault is
 * created.
 *
 * The backend has no say in what a vault will be. Every signer's browser checks the finished vault
 * against the terms they signed.
 */
export class Setups {
  readonly #store: SetupStore;
  readonly #reader: Reader;
  readonly #sender: Sender;
  readonly #vaults: Vaults;
  readonly #now: Clock;
  readonly #pause: number;
  readonly #creating = new Map<string, Promise<void>>();

  /** `pause` is how long to wait between looks for a new vault, in milliseconds. */
  constructor(
    store: SetupStore,
    reader: Reader,
    sender: Sender,
    vaults: Vaults,
    now: Clock = clock,
    pause = 2_000,
  ) {
    this.#store = store;
    this.#reader = reader;
    this.#sender = sender;
    this.#vaults = vaults;
    this.#now = now;
    this.#pause = pause;
  }

  propose(terms: SetupTerms): SetupReply {
    const problem = checkTerms(terms);
    if (problem) throw new Refused("WrongTerms", problem);
    const id = randomBytes(16).toString("hex");
    const ownerCode = randomBytes(32).toString("hex");
    const now = this.#now();
    this.#store.add(id, terms, hashCode(ownerCode), now, now + LIFE);
    return { setup: this.view(id), ownerCode };
  }

  view(id: string): SetupView {
    const setup = this.#store.find(id, this.#now());
    if (!setup) throw new NoSetup();
    return { ...setup, creating: setup.vault === null && this.#creating.has(id) };
  }

  join(id: string, { seat, wallet, signature, quantumSafe: proof }: JoinRequest): SetupView {
    const { terms, seats, vault } = this.view(id);
    const [signer, place] = [terms.signers[seat], seats[seat]];
    if (!signer || !place) throw new Refused("NoSuchSeat", "This multisig has no such seat.");
    if (signer.wallet !== null && signer.wallet !== wallet) {
      throw new Refused("WrongWallet", `${signer.name}'s seat is kept for another wallet.`);
    }
    const quantumSafe = proof && provenKey(id, terms, seat, proof);
    if (proof && !quantumSafe) {
      throw new Refused("WrongSignature", "The quantum-safe key didn't sign for this seat.");
    }
    if (!hasJoined(id, terms, seat, { wallet, signature, quantumSafe })) {
      throw new Refused(
        "WrongSignature",
        "The signature isn't this wallet's, or not for this seat.",
      );
    }
    // The app asks again if it never heard back.
    if (place.wallet === wallet && place.quantumSafe === quantumSafe) return this.view(id);
    if (vault) throw new Refused("AlreadyCreated", "This multisig has already been created.");
    if (place.wallet) throw new Refused("SeatTaken", `${signer.name}'s seat has been taken.`);
    if (seats.some((other) => other.wallet === wallet)) {
      throw new Refused("AlreadyJoined", "This wallet already has a seat in this multisig.");
    }
    if (quantumSafe && seats.some((other) => other.quantumSafe === quantumSafe)) {
      throw new Refused(
        "AlreadyJoined",
        "This quantum-safe key already has a seat in this multisig.",
      );
    }
    // Otherwise the seat that is kept for this wallet could never be filled.
    const own = terms.signers.find((other) => other !== signer && other.wallet === wallet);
    if (own) throw new Refused("WrongWallet", `This wallet has its own seat, as ${own.name}.`);
    this.#store.takeSeat(id, seat, wallet, signature, quantumSafe);
    return this.view(id);
  }

  async freeSeat(id: string, code: string, seat: number): Promise<SetupView> {
    this.#checkOwner(id, code);
    await this.settle(id);
    const { terms } = this.#unfinished(id);
    if (!terms.signers[seat]) throw new Refused("NoSuchSeat", "This multisig has no such seat.");
    this.#store.freeSeat(id, seat);
    return this.view(id);
  }

  async cancel(id: string, code: string): Promise<void> {
    this.#checkOwner(id, code);
    await this.settle(id);
    this.#unfinished(id);
    this.#store.remove(id);
  }

  /** Creates the vault everyone signed for. Asking twice gives the same vault. */
  async create(id: string, code: string): Promise<SetupView> {
    this.#checkOwner(id, code);
    let creating = this.#creating.get(id);
    if (!creating) {
      creating = this.#create(id).finally(() => this.#creating.delete(id));
      this.#creating.set(id, creating);
    }
    await creating;
    return this.view(id);
  }

  /**
   * Finds out whether a vault appeared after we stopped hearing about it, for example in a crash.
   * Throws while it still could.
   */
  async settle(id: string): Promise<void> {
    for (const { vault, until } of this.#store.attempts(id)) {
      if (await this.#exists(vault)) return this.#accept(id, vault);
      if (this.#now() <= until + MARGIN) {
        throw new Unavailable("The multisig is still being created. Please try again in a minute.");
      }
      log(`Multisig ${vault} of setup ${id} never appeared`);
      this.#store.forgetAttempt(vault);
    }
  }

  /** Settles what a crash left open, unless it is still being worked on. */
  async tidy(): Promise<void> {
    for (const id of this.#store.uncertain()) {
      if (this.#creating.has(id)) continue;
      await this.settle(id).catch((error: unknown) => log(`Setup ${id} isn't settled yet`, error));
    }
    this.#store.forgetExpired(this.#now());
  }

  async #create(id: string): Promise<void> {
    await this.settle(id);
    if (this.view(id).vault) return;
    const agreed = this.#agreed(id);
    try {
      const { vault, transaction } = await this.#sender.create(agreed, (address, until) =>
        this.#store.addAttempt(id, { vault: address, until }),
      );
      log(`Created vault ${vault} in ${transaction}`);
      for (let look = 1; !(await this.#exists(vault)); look += 1) {
        if (look === LOOKS) throw new Unavailable("The new multisig can't be read yet.");
        await sleep(this.#pause);
      }
      await this.#accept(id, vault);
    } catch (error) {
      log(`Setup ${id} has no vault yet`, error);
      throw error;
    }
  }

  /** The vault that everyone signed for. Every signature is checked again, because this can't be undone. */
  #agreed(id: string): NewVault {
    const { terms, seats } = this.view(id);
    const taken = seats.map(({ name, wallet, signature, quantumSafe }, seat) => {
      if (!wallet || !signature) {
        throw new Refused("NotEveryone", `${name} hasn't joined yet. Every seat must be taken.`);
      }
      if (!hasJoined(id, terms, seat, { wallet, signature, quantumSafe })) {
        throw new Refused("WrongSignature", `${name}'s signature isn't right. Free their seat.`);
      }
      return { name, wallet, quantumSafe };
    });
    return newVault(terms, taken);
  }

  async #exists(vault: string): Promise<boolean> {
    try {
      await this.#reader.check(vault);
      return true;
    } catch (error) {
      if (error instanceof NotAVault) return false;
      throw error;
    }
  }

  /** Shows a new vault to its signers, if it is exactly what they agreed to. */
  async #accept(id: string, vault: string): Promise<void> {
    const terms = await this.#reader.terms(vault);
    if (!isAsAgreed(terms, this.#agreed(id))) {
      log(`Multisig ${vault} isn't what setup ${id} agreed to`);
      this.#store.forgetAttempt(vault);
      throw new Refused(
        "NotAsAgreed",
        "The new multisig isn't what everyone signed, so nobody should use it. Please try again.",
      );
    }
    this.#store.finish(id, vault, this.#now());
    this.#store.forgetAttempt(vault);
    // If this fails, the vault is found again later.
    await this.#vaults.view(vault).catch((error: unknown) => log("Couldn't read back", error));
  }

  /** A setup that may still change. A vault that is being created already has its signers. */
  #unfinished(id: string): SetupView {
    if (this.#creating.has(id)) {
      throw new Unavailable("The multisig is being created. Please try again in a minute.");
    }
    const setup = this.view(id);
    if (setup.vault) throw new Refused("AlreadyCreated", "This multisig has already been created.");
    return setup;
  }

  #checkOwner(id: string, code: string): void {
    this.view(id);
    const hash = this.#store.ownerHash(id);
    if (!hash || !timingSafeEqual(hashCode(code), hash)) throw new NotYours();
  }
}

function hashCode(code: string): Buffer {
  return createHash("sha256").update(code).digest();
}
