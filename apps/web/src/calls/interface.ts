/** What a contract can do, for a form and for its errors. */
import { useQuery } from "@tanstack/react-query";
import { StrKey } from "@stellar/stellar-sdk";

import { load } from "../wallet/load.ts";
import type { ContractFunction } from "./fields.ts";

export interface Interface {
  functions: ContractFunction[];
  /** The contract's own errors, by number. */
  errors: Map<number, { name: string; about: string }>;
}

/** There is no contract here, or none that says what it can do. */
export class NoInterface extends Error {}

/**
 * What a contract can do right now. Its owner may be able to change that later, so this is read again
 * for every answer. Null asks for nothing.
 */
export const useInterface = (address: string | null) =>
  useQuery({
    queryKey: ["interface", address],
    queryFn: async () => (await load(import("./read-interface.ts"))).readInterface(address!),
    enabled: address !== null && StrKey.isValidContract(address),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: (failures, error) => failures < 2 && !(error instanceof NoInterface),
  });
