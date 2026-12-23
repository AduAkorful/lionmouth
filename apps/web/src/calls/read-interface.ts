/** Reads what a contract can do from Stellar itself. */
import { contract } from "@stellar/stellar-sdk";

import { PASSPHRASE, RPC_URL, server } from "../data/network.ts";
import { isOffline, NO_NETWORK } from "../data/words.ts";
import { readErrors, readFunctions } from "./fields.ts";
import { type Interface, NoInterface } from "./interface.ts";

export async function readInterface(address: string): Promise<Interface> {
  const spec = await readSpec(address);
  return { functions: readFunctions(spec), errors: readErrors(spec) };
}

async function readSpec(contractId: string): Promise<contract.Spec> {
  // Stellar's library also knows what an asset's own contract can do, which has no code to read.
  const client = await contract.Client.from({
    contractId,
    rpcUrl: RPC_URL,
    networkPassphrase: PASSPHRASE,
    server,
  }).catch((cause: unknown) => {
    // Without a number, the answer came, but there was nothing in it that describes the contract.
    const { code } = (cause ?? {}) as { code?: unknown };
    if (code === 404) throw new NoInterface("There is no contract at this address.");
    if (cause instanceof Error && !isOffline(cause)) {
      throw new NoInterface("This contract doesn't say what it can do.", { cause });
    }
    throw new Error(NO_NETWORK, { cause });
  });
  return client.spec;
}
