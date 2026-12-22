import { VaultClient } from "@lionmouth/shared";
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
  type xdr,
} from "@stellar/stellar-sdk";

import { Refused, Unavailable } from "../errors.ts";

/** Lionmouth only runs on the test network for now. */
export const PASSPHRASE = Networks.TESTNET;

/** One connection to Stellar, shared by everything that reads or sends. */
export class Network {
  readonly server: rpc.Server;
  readonly #rpcUrl: string;

  constructor(rpcUrl: string) {
    this.#rpcUrl = rpcUrl;
    this.server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });
  }

  /** The vault's functions. Without a key they can be test-run, but not sent. */
  vault(id: string, key?: Keypair): VaultClient {
    return new VaultClient({
      contractId: id,
      rpcUrl: this.#rpcUrl,
      networkPassphrase: PASSPHRASE,
      server: this.server,
      ...(key && { publicKey: key.publicKey(), signTransaction: key }),
    });
  }

  /** Calls a contract function that only reads. */
  async read(contract: string, name: string, args: xdr.ScVal[]): Promise<unknown> {
    // Reading needs a source account, but it doesn't have to exist.
    const nobody = new Account(Keypair.random().publicKey(), "0");
    const question = new TransactionBuilder(nobody, {
      fee: BASE_FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(Operation.invokeContractFunction({ contract, function: name, args }))
      .setTimeout(30)
      .build();
    const answer = await this.server.simulateTransaction(question);
    if (!rpc.Api.isSimulationSuccess(answer) || !answer.result) {
      throw new Unavailable(`${name} didn't answer.`);
    }
    return scValToNative(answer.result.retval);
  }

  async balance(token: string, of: string): Promise<bigint> {
    const balance = await this.read(token, "balance", [new Address(of).toScVal()]);
    if (typeof balance !== "bigint") throw new Unavailable("The token gave no balance.");
    return balance;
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
  if (known) throw new Refused(known.code, known.message);
  if (simulation.error.includes("Error(Crypto,")) {
    throw new Refused("WrongSignature", "The signature isn't this signer's.");
  }
  if (simulation.error.includes("Error(Auth,")) {
    throw new Refused("NotAuthorised", "This call isn't signed by the account it acts for.");
  }
  throw new Refused("Failed", "Stellar refused this call in a test run.");
}
