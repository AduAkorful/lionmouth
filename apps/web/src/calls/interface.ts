/** Reads what a contract can do from Stellar itself, for a form and for its errors. */
import { useQuery } from "@tanstack/react-query";
import { contract, StrKey } from "@stellar/stellar-sdk";

import { PASSPHRASE, RPC_URL, server } from "../data/network.ts";
import { isOffline, NO_NETWORK } from "../data/words.ts";
import { type ContractFunction, readErrors, readFunctions } from "./fields.ts";

export interface Interface {
  functions: ContractFunction[];
  /** The contract's own errors, by number. */
  errors: Map<number, { name: string; about: string }>;
}

/** There is no contract here, or none that says what it can do. */
export class NoInterface extends Error {}

/**
 * What a contract can do right now. Its owner may be able to change that later, so this is read again
 * for every answer.
 */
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

/** Null asks for nothing. */
export const useInterface = (address: string | null) =>
  useQuery({
    queryKey: ["interface", address],
    queryFn: () => readInterface(address!),
    enabled: address !== null && StrKey.isValidContract(address),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: (failures, error) => failures < 2 && !(error instanceof NoInterface),
  });
