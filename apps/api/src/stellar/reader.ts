import type { Payee, Question, Seal, Settings } from "@lionmouth/shared";

import { NotAVault } from "../errors.ts";
import type { Network } from "./network.ts";

export interface VaultState {
  settings: Settings;
  payees: Payee[];
  /** The number of the newest question. */
  latest: number;
  /** In the same order as the assets. Null if the token didn't answer. */
  balances: (bigint | null)[];
}

export interface QuestionState {
  question: Question;
  /** Each sealed answer that still exists, by the signer's wallet. */
  seals: Map<string, Seal>;
}

/** Reads vaults straight from Stellar. */
export interface Reader {
  /** Throws `NotAVault` unless the vault runs code that Lionmouth released. */
  check(vault: string): Promise<void>;
  vault(vault: string): Promise<VaultState>;
  question(vault: string, id: number, signers: readonly string[]): Promise<QuestionState>;
}

export class StellarReader implements Reader {
  readonly #network: Network;
  readonly #code: ReadonlySet<string>;

  constructor(network: Network, code: readonly string[]) {
    this.#network = network;
    this.#code = new Set(code);
  }

  async check(vault: string): Promise<void> {
    const { executable } = await this.#network.server
      .getContractInstance(vault)
      .catch((error: unknown) => {
        if ((error as { code?: number }).code === 404) throw new NotAVault();
        throw error;
      });
    if (executable.type !== "contractExecutableWasm") throw new NotAVault();
    const hash = Buffer.from(executable.wasmHash.value).toString("hex");
    if (!this.#code.has(hash)) throw new NotAVault();
  }

  async vault(vault: string): Promise<VaultState> {
    const client = this.#network.vault(vault);
    const [settings, payees, latest] = await Promise.all([
      client.settings().then((tx) => tx.result),
      client.payees().then((tx) => tx.result),
      client.latest().then((tx) => tx.result),
    ]);
    // Anyone can create a vault with a broken token, so one that doesn't answer is expected.
    const balances = await Promise.all(
      settings.assets.map((asset) => this.#network.balance(asset.token, vault).catch(() => null)),
    );
    return { settings, payees, latest, balances };
  }

  async question(vault: string, id: number, signers: readonly string[]): Promise<QuestionState> {
    const client = this.#network.vault(vault);
    const [question, found] = await Promise.all([
      client.question({ question: id }).then((tx) => tx.result.unwrap()),
      Promise.all(
        signers.map(async (signer) => {
          const { result } = await client.sealed({ question: id, signer });
          return [signer, result] as const;
        }),
      ),
    ]);
    const seals = new Map<string, Seal>();
    for (const [signer, seal] of found) if (seal) seals.set(signer, seal);
    return { question, seals };
  }
}
