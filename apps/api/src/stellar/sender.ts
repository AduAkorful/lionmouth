import { setTimeout as sleep } from "node:timers/promises";

import type { Answer, Seal } from "@lionmouth/shared";
import {
  type FeeBumpTransaction,
  type Keypair,
  type rpc,
  type Transaction,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

import { Refused, Unavailable } from "../errors.ts";
import type { FeeAccounts } from "./fee-accounts.ts";
import { type Network, PASSPHRASE, throwIfRefused } from "./network.ts";
import { readSignedCall } from "./signed-call.ts";

export interface SignedSeal extends Seal {
  signer: string;
  signature: Uint8Array;
}

/**
 * Sends calls to vaults, pays their fees and waits until they are final. Each returns the
 * transaction's hash.
 *
 * Every call is test-run first, so one that would fail costs nothing.
 */
export interface Sender {
  seal(vault: string, question: number, seal: SignedSeal): Promise<string>;
  open(vault: string, question: number, answers: Answer[]): Promise<string>;
  /** Sends a transaction that a signer has already signed. */
  forward(vault: string, signed: string): Promise<string>;
}

/** What we offer per operation to be included, in stroops. A call's storage and work cost extra. */
const INCLUSION_FEE = "10000";
/** The most one call may cost us: 2 XLM. A normal one costs less than a tenth of that. */
const MAX_FEE = 20_000_000n;
/** After this many seconds a transaction can no longer be included. */
const TIME_LIMIT = 30;

/** The vault changed between the test run and the real one, so it needs another look. */
class Overtaken extends Error {}

export class StellarSender implements Sender {
  readonly #network: Network;
  readonly #accounts: FeeAccounts;
  readonly #pause: number;

  /** `pause` is how long to wait between questions to Stellar, in milliseconds. */
  constructor(network: Network, accounts: FeeAccounts, pause = 1_000) {
    this.#network = network;
    this.#accounts = accounts;
    this.#pause = pause;
  }

  seal(vault: string, question: number, seal: SignedSeal): Promise<string> {
    return this.#call((account) =>
      this.#network.vault(vault, account).seal({ question, ...seal }, OPTIONS),
    );
  }

  open(vault: string, question: number, answers: Answer[]): Promise<string> {
    return this.#call((account) =>
      this.#network.vault(vault, account).open({ question, answers }, OPTIONS),
    );
  }

  async forward(vault: string, signed: string): Promise<string> {
    const inner = readSignedCall(signed, vault, Date.now() / 1000);
    throwIfRefused(await this.#network.server.simulateTransaction(inner));
    return this.#accounts.use(async (account) => {
      const bump = TransactionBuilder.buildFeeBumpTransaction(
        account,
        INCLUSION_FEE,
        inner,
        PASSPHRASE,
      );
      bump.sign(account);
      try {
        return await this.#submit(bump, Number(inner.timeBounds?.maxTime));
      } catch (error) {
        if (!(error instanceof Overtaken)) throw error;
        throw new Refused("SignAgain", "Something else happened first. Please sign again.");
      }
    });
  }

  #call(
    prepare: (account: Keypair) => Promise<{
      simulation?: rpc.Api.SimulateTransactionResponse;
      sign: () => Promise<void>;
      signed?: Transaction;
    }>,
  ): Promise<string> {
    return this.#accounts.use(async (account) => {
      for (let attempt = 1; ; attempt += 1) {
        // A second look either works or gives the vault's own reason for refusing.
        const call = await prepare(account);
        throwIfRefused(call.simulation);
        await call.sign();
        if (!call.signed) throw new Unavailable("The call couldn't be signed.");
        try {
          return await this.#submit(call.signed, Number(call.signed.timeBounds?.maxTime));
        } catch (error) {
          if (!(error instanceof Overtaken)) throw error;
          if (attempt === 2) throw new Unavailable("The call kept being overtaken by others.");
        }
      }
    });
  }

  /** Sends a transaction that stops being valid at `until`, and waits until its fate is certain. */
  async #submit(transaction: Transaction | FeeBumpTransaction, until: number): Promise<string> {
    if (BigInt(transaction.fee) > MAX_FEE) {
      throw new Refused("TooExpensive", "This call would cost too much to send.");
    }
    const { server } = this.#network;
    const hash = Buffer.from(transaction.hash()).toString("hex");
    for (;;) {
      // If the reply is lost, the transaction may still have arrived. Waiting for it settles that.
      const reply = await server.sendTransaction(transaction).catch(() => null);
      if (reply?.status === "ERROR") throw new Overtaken();
      if (reply?.status !== "TRY_AGAIN_LATER") return this.#settle(hash, until);
      if (Date.now() / 1000 > until) throw new Unavailable("Stellar is too busy right now.");
      await sleep(this.#pause);
    }
  }

  async #settle(hash: string, until: number): Promise<string> {
    // The network's own clock decides, but this must end even if its servers stop answering.
    while (Date.now() / 1000 < until + 60) {
      const result = await this.#network.server.getTransaction(hash).catch(() => null);
      if (result?.status === "SUCCESS") return hash;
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
}

const OPTIONS = { fee: INCLUSION_FEE, timeoutInSeconds: TIME_LIMIT };
