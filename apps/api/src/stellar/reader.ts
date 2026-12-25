import type { Payee, Question, Seal, Settings } from "@lionmouth/shared";
import { Contract, scValToNative } from "@stellar/stellar-sdk";

import { NotAVault } from "../errors.ts";
import type { Network } from "./network.ts";

/** Who a vault's signers are, whom it can pay and what it can call. */
export interface VaultTerms {
  settings: Settings;
  payees: Payee[];
  /** The ledger this was read from. */
  ledger: number;
}

/** What a vault is at now. */
export interface VaultStanding {
  /** The number of the newest question. */
  latest: number;
  /** In the same order as the assets. Null if the token didn't answer. */
  balances: (bigint | null)[];
  /**
   * The ledger this was read from. Stellar's servers can be a few ledgers behind each other, so a
   * later reading isn't always a newer one.
   */
  ledger: number;
}

export interface QuestionState {
  question: Question;
  /** Each sealed answer that still exists, by the signer's wallet. */
  seals: Map<string, Seal>;
  ledger: number;
}

/** Reads vaults straight from Stellar. */
export interface Reader {
  /** Throws `NotAVault` unless the vault runs our code. */
  check(vault: string): Promise<void>;
  terms(vault: string): Promise<VaultTerms>;
  /** `tokens` are the vault's own. */
  standing(vault: string, tokens: readonly string[]): Promise<VaultStanding>;
  question(vault: string, id: number, signers: readonly string[]): Promise<QuestionState>;
  /**
   * The newest question there was when the signers last changed, or 0 if they never did. The ones after
   * it are the present signers' own.
   */
  lastChange(vault: string): Promise<{ question: number; ledger: number }>;
}

export class StellarReader implements Reader {
  readonly #network: Network;
  readonly #code: string;
  /** The vaults we checked. Their code can't change. */
  readonly #checked = new Set<string>();

  constructor(network: Network, code: string) {
    this.#network = network;
    this.#code = code;
  }

  async check(vault: string): Promise<void> {
    if (this.#checked.has(vault)) return;
    const { executable } = await this.#network.server
      .getContractInstance(vault)
      .catch((error: unknown) => {
        if ((error as { code?: number }).code === 404) throw new NotAVault();
        throw error;
      });
    if (executable.type !== "contractExecutableWasm") throw new NotAVault();
    const hash = Buffer.from(executable.wasmHash.value).toString("hex");
    if (hash !== this.#code) throw new NotAVault();
    this.#checked.add(vault);
  }

  async terms(vault: string): Promise<VaultTerms> {
    const client = this.#network.vault(vault);
    const [settings, payees] = await Promise.all([client.settings(), client.payees()]);
    return {
      settings: settings.result,
      payees: payees.result,
      ledger: Math.min(ledgerOf(settings), ledgerOf(payees)),
    };
  }

  async standing(vault: string, tokens: readonly string[]): Promise<VaultStanding> {
    const [latest, ...held] = await Promise.all([
      this.#network.vault(vault).latest(),
      // A token that doesn't answer mustn't hide the rest of the vault.
      ...tokens.map((token) => this.#network.balance(token, vault).catch(() => null)),
    ]);
    const ledgers = held.flatMap((one) => (one ? [one.ledger] : []));
    return {
      latest: latest.result,
      balances: held.map((one) => one && one.balance),
      ledger: Math.min(ledgerOf(latest), ...ledgers),
    };
  }

  async question(vault: string, id: number, signers: readonly string[]): Promise<QuestionState> {
    const client = this.#network.vault(vault);
    const [question, ...found] = await Promise.all([
      client.question({ question: id }),
      ...signers.map((signer) => client.sealed({ question: id, signer })),
    ]);
    const seals = new Map<string, Seal>();
    for (const [i, { result }] of found.entries()) if (result) seals.set(signers[i]!, result);
    return {
      question: question.result.unwrap(),
      seals,
      ledger: Math.min(ledgerOf(question), ...found.map(ledgerOf)),
    };
  }

  async lastChange(vault: string): Promise<{ question: number; ledger: number }> {
    // The contract keeps this for itself, so it has no function that tells it.
    const { entries, latestLedger } = await this.#network.server.getLedgerEntries(
      new Contract(vault).getFootprint(),
    );
    const instance = entries[0]?.val;
    if (instance?.type !== "contractData") throw new NotAVault();
    const { val } = instance.contractData;
    if (val.type !== "scvContractInstance") throw new NotAVault();
    const found = val.instance.storage?.find(({ key }) => {
      const name: unknown = scValToNative(key);
      return Array.isArray(name) && name[0] === "CalledOff";
    });
    return { question: found ? Number(scValToNative(found.val)) : 0, ledger: latestLedger };
  }
}

function ledgerOf({ simulation }: { simulation?: { latestLedger: number } }): number {
  return simulation?.latestLedger ?? 0;
}
