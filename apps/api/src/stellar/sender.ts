import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { type Answer, completeCall, formatAmount } from "@lionmouth/shared";
import {
  Address,
  type FeeBumpTransaction,
  type Keypair,
  rpc,
  type Transaction,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";

import { Refused, Unavailable } from "../errors.ts";
import type { FeeAccounts } from "./fee-accounts.ts";
import { type Network, type NewVault, PASSPHRASE, throwIfRefused } from "./network.ts";
import { readSignedCall } from "./signed-call.ts";

/** A transaction that is final, and the ledger it is in. */
export interface Sent {
  transaction: string;
  ledger: number;
}

/**
 * Sends calls to vaults, pays their fees and waits until they are final.
 *
 * Every call is test-run first, so one that would fail costs nothing.
 */
export interface Sender {
  open(vault: string, question: number, answers: Answer[]): Promise<Sent>;
  run(vault: string, question: number): Promise<Sent>;
  /**
   * Sends a transaction that someone has already signed. It may only use the vault, or add one of its
   * `tokens` to it. Sending the same one again gives the same reply and costs nothing.
   */
  forward(vault: string, tokens: readonly string[], signed: string): Promise<Forwarded>;
  /**
   * Creates a vault. `beforeSending` hears its address and the last moment it can appear, in seconds
   * since 1970, so that a vault can still be found if we never hear what became of it.
   */
  create(vault: NewVault, beforeSending: BeforeSending): Promise<CreatedVault>;
}

export interface Forwarded extends Sent {
  /** The question it was about, if that already existed. */
  question: number | null;
}

export type BeforeSending = (address: string, until: number) => void;

export interface CreatedVault {
  vault: string;
  transaction: string;
}

/** What we offer per operation to be included, in stroops. A call's storage and work cost extra. */
const INCLUSION_FEE = "10000";
/** After this many seconds a transaction can no longer be included. */
const TIME_LIMIT = 30;
/**
 * Only a new vault may cost the most we pay. Every other call may cost this many times less. The
 * dearest are keeping an answer for four weeks and opening fifteen answers at once, and they cost
 * about half as much as the largest vault.
 */
const CALLS_COST_LESS = 2n;

/** The vault changed between the test run and the real one, so it needs another look. */
class Overtaken extends Error {}

/** What a wallet signed and we are still sending. */
interface Underway {
  hash: string;
  sent: Promise<Sent>;
}

/** A call that hasn't been test-run yet. */
interface Draft {
  raw?: TransactionBuilder;
}

export class StellarSender implements Sender {
  readonly #network: Network;
  readonly #accounts: FeeAccounts;
  readonly #code: string;
  readonly #maxFee: bigint;
  readonly #pause: number;
  /** By wallet. Stellar takes one transaction at a time from each. */
  readonly #underway = new Map<string, Underway>();

  /**
   * `code` is the hash of the code that new vaults run. `maxFee` is the most a new vault may cost us,
   * in stroops. `pause` is how long to wait between questions to Stellar, in milliseconds.
   */
  constructor(
    network: Network,
    accounts: FeeAccounts,
    code: string,
    maxFee: bigint,
    pause = 1_000,
  ) {
    this.#network = network;
    this.#accounts = accounts;
    this.#code = code;
    this.#maxFee = maxFee;
    this.#pause = pause;
  }

  open(vault: string, question: number, answers: Answer[]): Promise<Sent> {
    return this.#call((account) =>
      this.#network.vault(vault, account).open({ question, answers }, OPTIONS),
    );
  }

  run(vault: string, question: number): Promise<Sent> {
    return this.#call((account) => this.#network.vault(vault, account).run({ question }, OPTIONS));
  }

  async create(vault: NewVault, beforeSending: BeforeSending): Promise<CreatedVault> {
    const salt = randomBytes(32);
    let address = "";
    const { transaction } = await this.#call(
      (account) =>
        this.#network
          .newVault(vault, this.#code, salt, account, OPTIONS)
          .catch((error: unknown) => {
            if ((error as { code?: number }).code !== 404) throw error;
            throw new Unavailable("The vault's code isn't on this network yet.", { cause: error });
          }),
      this.#maxFee,
      (result, until) => {
        address = Address.fromScVal(result).toString();
        beforeSending(address, until);
      },
    );
    return { vault: address, transaction };
  }

  async forward(vault: string, tokens: readonly string[], signed: string): Promise<Forwarded> {
    const { transaction, question } = readSignedCall(signed, vault, tokens, Date.now() / 1000);
    const hash = hashOf(transaction);
    let underway = this.#underway.get(transaction.source);
    // The app asks again if it never heard back, perhaps while we are still busy with it.
    if (underway && underway.hash !== hash) {
      throw new Refused("OneAtATime", "Your last call is still on its way. Try again in a moment.");
    }
    if (!underway) {
      const sent = this.#payFor(transaction, hash)
        .catch(async (error: unknown) => {
          // Stellar takes a transaction only once. If this very one is in, that is a success.
          const earlier = await this.#find(hash);
          if (earlier?.status === "SUCCESS") return asSent(earlier);
          throw error;
        })
        .finally(() => this.#underway.delete(transaction.source));
      underway = { hash, sent };
      this.#underway.set(transaction.source, underway);
    }
    return { ...(await underway.sent), question };
  }

  async #payFor(inner: Transaction, hash: string): Promise<Sent> {
    const until = Number(inner.timeBounds?.maxTime);
    if (until <= Date.now() / 1000) {
      throw new Refused("SignedTooLate", "This took too long. Please sign again.");
    }
    // Without "enforce", a test run only notes whose approval is missing, and we would pay to find out.
    throwIfRefused(await this.#network.server.simulateTransaction(inner, undefined, "enforce"));
    const most = this.#maxFee / CALLS_COST_LESS;
    return this.#accounts.share(most, async (account) => {
      const bump = payWith(account, inner, most);
      try {
        return await this.#submit(bump, until, hash);
      } catch (error) {
        if (!(error instanceof Overtaken)) throw error;
        throw new Refused("SignAgain", "Something else happened first. Please sign again.");
      }
    });
  }

  /** Sends a call of our own. `beforeSending` hears what the test run returned. */
  #call(
    write: (account: Keypair) => Promise<Draft>,
    most = this.#maxFee / CALLS_COST_LESS,
    beforeSending?: (result: xdr.ScVal, until: number) => void,
  ): Promise<Sent> {
    return this.#accounts.use(most, async (account) => {
      for (let attempt = 1; ; attempt += 1) {
        // A second look either works or gives the vault's own reason for refusing.
        const draft = (await write(account)).raw!.build();
        const trial = await this.#network.server.simulateTransaction(draft);
        throwIfRefused(trial);
        if (!rpc.Api.isSimulationSuccess(trial) || !trial.result) {
          throw new Unavailable("Stellar didn't test-run this call.");
        }
        const inner = completeCall(draft, trial);
        inner.sign(account);
        const bump = payWith(account, inner, most);
        const until = Number(inner.timeBounds?.maxTime);
        beforeSending?.(trial.result.retval, until);
        try {
          return await this.#submit(bump, until, hashOf(inner));
        } catch (error) {
          if (!(error instanceof Overtaken)) throw error;
          if (attempt === 2) throw new Unavailable("The call kept being overtaken by others.");
        }
      }
    });
  }

  /**
   * Sends a transaction that stops being valid at `until`, and waits until its fate is certain. `hash`
   * is that of the one inside, because someone else may have wrapped it too.
   */
  async #submit(transaction: FeeBumpTransaction, until: number, hash: string): Promise<Sent> {
    for (;;) {
      // If the reply is lost, the transaction may still have arrived. Waiting for it settles that.
      const reply = await this.#network.server.sendTransaction(transaction).catch(() => null);
      if (reply?.status === "ERROR") throw new Overtaken();
      if (reply?.status !== "TRY_AGAIN_LATER") return this.#settle(hash, until);
      if (Date.now() / 1000 > until) throw new Unavailable("Stellar is too busy right now.");
      await sleep(this.#pause);
    }
  }

  async #settle(hash: string, until: number): Promise<Sent> {
    // The network's own clock decides, but this must end even if its servers stop answering.
    while (Date.now() / 1000 < until + 60) {
      const result = await this.#find(hash);
      if (result?.status === "SUCCESS") return asSent(result);
      if (result?.status === "FAILED") throw new Overtaken();
      if (result && Number(result.latestLedgerCloseTime) > until) {
        throw new Unavailable(
          "The transaction didn't make it in time. It never will, so try again.",
        );
      }
      await sleep(this.#pause);
    }
    throw new Unavailable("Stellar's servers stopped answering.");
  }

  /** Null if Stellar's servers don't answer. */
  #find(hash: string): Promise<rpc.Api.GetTransactionResponse | null> {
    return this.#network.server.getTransaction(hash).catch(() => null);
  }
}

/** Wraps a transaction in one that pays for it, unless that costs more than `most`. */
function payWith(account: Keypair, inner: Transaction, most: bigint): FeeBumpTransaction {
  const bump = TransactionBuilder.buildFeeBumpTransaction(
    account,
    INCLUSION_FEE,
    inner,
    PASSPHRASE,
  );
  const fee = BigInt(bump.fee);
  if (fee > most) {
    const xlm = formatAmount(fee, 7);
    throw new Refused(
      "TooExpensive",
      `Stellar asks ${xlm} XLM for this, more than we pay at once.`,
    );
  }
  bump.sign(account);
  return bump;
}

function hashOf(transaction: Transaction | FeeBumpTransaction): string {
  return Buffer.from(transaction.hash()).toString("hex");
}

/** With the hash that the vault's events have, which is that of the outer transaction. */
function asSent({ envelopeXdr, ledger }: rpc.Api.GetSuccessfulTransactionResponse): Sent {
  return { transaction: hashOf(TransactionBuilder.fromXdr(envelopeXdr, PASSPHRASE)), ledger };
}

const OPTIONS = { fee: INCLUSION_FEE, timeoutInSeconds: TIME_LIMIT, simulate: false };
