import type { VaultView } from "@lionmouth/shared";
import { createContext, useContext } from "react";

import type { Person } from "../data/people.ts";

export interface VaultHere {
  vault: VaultView;
  /** The signers, in the vault's own order. */
  people: Person[];
  /** The signer who is looking, or null if the connected wallet isn't one. */
  me: Person | null;
}

export const VaultContext = createContext<VaultHere | null>(null);

/** The vault whose screen this is. */
export function useVaultHere(): VaultHere {
  const here = useContext(VaultContext);
  if (!here) throw new Error("useVaultHere needs a vault's screen around it.");
  return here;
}
