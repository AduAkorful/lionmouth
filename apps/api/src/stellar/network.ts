import {
  type Contract,
  firstError,
  type NewAsset,
  PatientServer,
  type Payee,
  type Rules,
  type Signer,
  VaultClient,
} from "@lionmouth/shared";
import {
  Account,
  Address,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

import { Refused, Unavailable } from "../errors.ts";

/** Lionmouth only runs on the test network for now. */
export const PASSPHRASE = Networks.TESTNET;

/** Every account has to keep this much, in stroops. It can't be spent on fees. */
const RESERVE = 10_000_000n;
/** How long one request to Stellar may take, in milliseconds. */
const PATIENCE = 10_000;

/** What a vault is created with. Its name, wait and assets stay as they are. */
export interface NewVault {
  name: string;
  signers: Signer[];
  rules: Rules;
  assets: NewAsset[];
  payees: Payee[];
  contracts: Contract[];
}

/** One connection to Stellar, shared by everything that reads or sends. */
export class Network {
  readonly server: rpc.Server;
  readonly #rpcUrl: string;

  constructor(rpcUrl: string) {
    this.#rpcUrl = rpcUrl;
    this.server = new PatientServer(rpcUrl, {
      allowHttp: rpcUrl.startsWith("http://"),
      timeout: PATIENCE,
    });
  }

  /** The vault's functions. Without a key they can be test-run, but not sent. */
  vault(id: string, key?: Keypair): VaultClient {
    return new VaultClient({ contractId: id, ...this.#as(key) });
  }

  /**
   * Writes the creation of a vault that runs the given code. Its address follows from the account that
   * creates it and the salt.
   */
  newVault(
    vault: NewVault,
    code: string,
    salt: Uint8Array,
    key: Keypair,
    options: { fee: string; timeoutInSeconds: number; simulate: boolean },
  ) {
    return VaultClient.deploy(
      { ...vault },
      { ...this.#as(key), ...options, wasmHash: code, format: "hex", salt },
    );
  }

  #as(key?: Keypair) {
    return {
      rpcUrl: this.#rpcUrl,
      networkPassphrase: PASSPHRASE,
      server: this.server,
      ...(key && { publicKey: key.publicKey(), signTransaction: key }),
    };
  }

  /** How much of a token someone has, and as of which ledger. */
  async balance(token: string, of: string): Promise<{ balance: bigint; ledger: number }> {
    // Reading needs a source account, but it doesn't have to exist.
    const nobody = new Account(Keypair.random().publicKey(), "0");
    const question = new TransactionBuilder(nobody, {
      fee: BASE_FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(
        Operation.invokeContractFunction({
          contract: token,
          function: "balance",
          args: [new Address(of).toScVal()],
        }),
      )
      .setTimeout(30)
      .build();
    const answer = await this.server.simulateTransaction(question);
    const balance: unknown =
      rpc.Api.isSimulationSuccess(answer) && answer.result && scValToNative(answer.result.retval);
    if (typeof balance !== "bigint") throw new Unavailable("The token gave no balance.");
    return { balance, ledger: answer.latestLedger };
  }

  /**
   * How much an account can pay in fees, in stroops. That is nothing if it doesn't exist any more,
   * because the test network starts over a few times a year.
   */
  async spendable(account: Keypair): Promise<bigint> {
    const accountId = account.xdrPublicKey();
    const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }));
    const [entry] = (await this.server.getLedgerEntries(key)).entries;
    return entry?.val.type === "account" ? entry.val.value.balance - RESERVE : 0n;
  }
}

/** Every named refusal in the contract, with the explanation from its source code. */
// The list comes with the generated client. The address is all zeros, and nothing is ever sent to it.
const REFUSALS = new Map(
  new Network("https://unused.invalid")
    .vault("CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM")
    .spec.errorCases()
    .map(({ value, name, doc }) => [
      Number(value),
      new Refused(String(name), String(doc).replace(/\s+/g, " ").trim()),
    ]),
);

/** Throws the vault's own reason if a test run was refused. */
export function throwIfRefused(simulation: rpc.Api.SimulateTransactionResponse | undefined): void {
  if (!simulation) throw new Unavailable("Stellar didn't test-run this call.");
  if (!rpc.Api.isSimulationError(simulation)) return;
  const code = /Error\(Contract, #(\d+)\)/.exec(simulation.error)?.[1];
  const known = code === undefined ? undefined : REFUSALS.get(Number(code));
  if (known) {
    const cause = causeOf(simulation);
    throw new Refused(known.code, known.message, cause === `Contract, #${code}` ? null : cause);
  }
  if (simulation.error.includes("Error(Crypto,")) {
    throw new Refused("WrongSignature", "The signature isn't this signer's.");
  }
  if (simulation.error.includes("Error(Auth,")) {
    throw new Refused("NotAuthorised", "This call isn't signed by the account it acts for.");
  }
  throw new Refused("Failed", "Stellar refused this call in a test run.");
}

/** What started it, such as "Contract, #3" or "Auth, InvalidAction". */
function causeOf({
  events,
  error: message,
}: rpc.Api.SimulateTransactionErrorResponse): string | null {
  const first = firstError(events);
  // Some servers write the errors into the message instead, from the last to the first.
  if (!first) return [...message.matchAll(/Error\((\w+, #?\w+)\)/g)].at(-1)?.[1] ?? null;
  const { error } = first;
  return error.type === "sceContract"
    ? `Contract, #${error.value}`
    : `${error.type.replace(/^sce/, "")}, ${error.value.name.replace(/^scec/, "")}`;
}
