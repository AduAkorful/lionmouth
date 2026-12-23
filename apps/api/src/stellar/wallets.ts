import type { Question, SealedAnswer, VaultClient } from "@lionmouth/shared";
import { completeCall } from "@lionmouth/shared";
import {
  Address,
  type Keypair,
  nativeToScVal,
  Operation,
  rpc,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

import { Unavailable } from "../errors.ts";
import type { FeeAccounts } from "./fee-accounts.ts";
import { type Network, PASSPHRASE, throwIfRefused } from "./network.ts";

/**
 * Wallets whose keys we hold, for people we play ourselves. They get no shortcut: what they sign goes
 * through `Vaults.call`, like what anyone else signs in their browser.
 */
export interface Wallets {
  /** Opens new accounts, each with this much XLM in its smallest unit. Either all of them or none. */
  openAccounts(balances: ReadonlyMap<string, bigint>): Promise<void>;
  /** Each of these returns a signed transaction, or throws the reason why Stellar would refuse it. */
  ask(vault: string, by: Keypair, label: string, opensAt: number): Promise<string>;
  /** `signer` is whose answer it is said to be. That should be `by`, unless they are cheating. */
  seal(
    vault: string,
    by: Keypair,
    question: Pick<Question, "id">,
    signer: string,
    sealed: SealedAnswer,
  ): Promise<string>;
  stop(vault: string, by: Keypair, question: number): Promise<string>;
  deposit(vault: string, by: Keypair, token: string, units: bigint): Promise<string>;
}

/** What we offer per operation to be included, in stroops. */
const INCLUSION_FEE = "10000";
/** For as many seconds a transaction can be included. */
const TIME_LIMIT = 60;
/** More than opening a few accounts can cost, in stroops. */
const OPENING_COSTS = 10_000_000n;

const OPTIONS = { fee: INCLUSION_FEE, timeoutInSeconds: TIME_LIMIT, simulate: false };

export class StellarWallets implements Wallets {
  readonly #network: Network;
  readonly #accounts: FeeAccounts;

  constructor(network: Network, accounts: FeeAccounts) {
    this.#network = network;
    this.#accounts = accounts;
  }

  async openAccounts(balances: ReadonlyMap<string, bigint>): Promise<void> {
    const total = [...balances.values()].reduce((sum, one) => sum + one, OPENING_COSTS);
    const { server } = this.#network;
    await this.#accounts.use(total, async (account) => {
      const draft = await this.#from(account);
      for (const [destination, units] of balances) {
        draft.addOperation(Operation.createAccount({ destination, startingBalance: inXlm(units) }));
      }
      const transaction = draft.build();
      transaction.sign(account);
      const { hash, status } = await server.sendTransaction(transaction);
      if (status !== "PENDING") throw new Unavailable(`Stellar didn't take it: ${status}.`);
      const result = await server.pollTransaction(hash, { attempts: TIME_LIMIT });
      if (result.status !== "SUCCESS") throw new Unavailable("The accounts weren't opened.");
    });
  }

  ask(vault: string, by: Keypair, label: string, opensAt: number): Promise<string> {
    const args = { signer: by.publicKey(), label, opens_at: BigInt(opensAt) };
    return this.#call(vault, by, (client) => client.ask(args, OPTIONS));
  }

  seal(
    vault: string,
    by: Keypair,
    { id }: Pick<Question, "id">,
    signer: string,
    { hash, signature, locked }: SealedAnswer,
  ): Promise<string> {
    const args = { question: id, signer, hash, signature, locked };
    return this.#call(vault, by, (client) => client.seal(args, OPTIONS));
  }

  stop(vault: string, by: Keypair, question: number): Promise<string> {
    const args = { signer: by.publicKey(), question };
    return this.#call(vault, by, (client) => client.stop(args, OPTIONS));
  }

  async deposit(vault: string, by: Keypair, token: string, units: bigint): Promise<string> {
    const transfer = Operation.invokeContractFunction({
      contract: token,
      function: "transfer",
      args: [
        new Address(by.publicKey()).toScVal(),
        new Address(vault).toScVal(),
        nativeToScVal(units, { type: "i128" }),
      ],
    });
    return this.#sign(by, (await this.#from(by)).addOperation(transfer));
  }

  async #call(
    vault: string,
    by: Keypair,
    write: (client: VaultClient) => Promise<{ raw?: TransactionBuilder }>,
  ): Promise<string> {
    return this.#sign(by, (await write(this.#network.vault(vault, by))).raw!);
  }

  async #from(account: Keypair): Promise<TransactionBuilder> {
    const source = await this.#network.server.getAccount(account.publicKey());
    return new TransactionBuilder(source, {
      fee: INCLUSION_FEE,
      networkPassphrase: PASSPHRASE,
    }).setTimeout(TIME_LIMIT);
  }

  /** Tries a call out, and signs what came of it. We pay its fee when it is sent. */
  async #sign(by: Keypair, builder: TransactionBuilder): Promise<string> {
    const draft = builder.build();
    const trial = await this.#network.server.simulateTransaction(draft);
    throwIfRefused(trial);
    if (!rpc.Api.isSimulationSuccess(trial)) {
      throw new Unavailable("Stellar didn't test-run this call.");
    }
    const call = completeCall(draft, trial);
    call.sign(by);
    return call.toXdr();
  }
}

/** 12_500_000n as "1.2500000", which is how the library wants it. */
function inXlm(units: bigint): string {
  const digits = units.toString().padStart(8, "0");
  return `${digits.slice(0, -7)}.${digits.slice(-7)}`;
}
