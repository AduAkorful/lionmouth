/**
 * What a vault is, whoever says so: the vault itself, our backend, or the terms its signers agreed
 * to. Written the same way for all three, so any two can be compared.
 */
import {
  ASSETS,
  type Contract,
  type Key,
  type KeyView,
  seatKey,
  type SetupView,
  type VaultView,
} from "@lionmouth/shared";

import { toHex } from "./hex.ts";

export interface Facts {
  name: string;
  /** `key` is what they sign their answers with, as `sayKey` writes it. */
  signers: { name: string; wallet: string; key: string }[];
  needed: number;
  /** In seconds. */
  wait: number;
  assets: { code: string; token: string; decimals: number }[];
  payees: { name: string; wallet: string }[];
  contracts: { name: string; address: string }[];
}

/** The same text for the same key, and never for two different ones. */
export const sayKey = ({ kind, value }: KeyView): string => `${kind} ${value}`;

export const viewKey = ({ tag, values: [bytes] }: Key): KeyView => ({
  kind: tag === "MlDsa65" ? "ml-dsa-65" : "ed25519",
  value: toHex(bytes),
});

const listContracts = (contracts: readonly Contract[]) =>
  contracts.map(({ name, address }) => ({ name, address }));

export const factsOfView = (vault: VaultView): Facts => ({
  name: vault.name,
  signers: vault.signers.map(({ name, wallet, key }) => ({ name, wallet, key: sayKey(key) })),
  needed: vault.needed,
  wait: vault.wait,
  assets: vault.assets.map(({ code, token, decimals }) => ({ code, token, decimals })),
  payees: vault.payees.map(({ name, wallet }) => ({ name, wallet })),
  contracts: listContracts(vault.contracts),
});

/** Seats nobody has taken have no wallet yet, so they never match a real vault. */
export const factsOfSetup = ({ terms, seats }: SetupView): Facts => ({
  name: terms.name,
  signers: seats.map(({ name, wallet, quantumSafe }) => ({
    name,
    wallet: wallet ?? "",
    key: wallet ? sayKey(viewKey(seatKey(wallet, quantumSafe))) : "",
  })),
  needed: terms.needed,
  wait: terms.wait,
  assets: ASSETS.filter(({ code }) => terms.assets.includes(code)).map(
    ({ code, token, decimals }) => ({ code, token, decimals }),
  ),
  payees: terms.payees.map(({ name, wallet }) => ({ name, wallet })),
  contracts: listContracts(terms.contracts),
});

/** The first thing two descriptions of a vault don't agree on, or null if they are the same. */
export function firstDifference(a: Facts, b: Facts): string | null {
  const pairs: [string, unknown, unknown][] = [
    ["Its name is different.", a.name, b.name],
    ["Its signers are different.", pairsOf(a.signers), pairsOf(b.signers)],
    ["A signer's key is different.", a.signers.map(keyIn), b.signers.map(keyIn)],
    ["The number of signatures it needs is different.", a.needed, b.needed],
    ["Its wait is different.", a.wait, b.wait],
    [
      "Its assets are different.",
      sorted(a.assets.map(({ code, token, decimals }) => `${code} ${token} ${decimals}`)),
      sorted(b.assets.map(({ code, token, decimals }) => `${code} ${token} ${decimals}`)),
    ],
    ["Its payees are different.", sorted(pairsOf(a.payees)), sorted(pairsOf(b.payees))],
    [
      "The contracts it can call are different.",
      sorted(a.contracts.map(({ name, address }) => `${name} ${address}`)),
      sorted(b.contracts.map(({ name, address }) => `${name} ${address}`)),
    ],
  ];
  const found = pairs.find(([, one, other]) => JSON.stringify(one) !== JSON.stringify(other));
  return found?.[0] ?? null;
}

const pairsOf = (list: readonly { name: string; wallet: string }[]) =>
  list.map(({ name, wallet }) => `${name} ${wallet}`);
const keyIn = ({ key }: { key: string }) => key;
/** The order of everything but the signers means nothing. */
const sorted = (list: readonly string[]) => [...list].sort();
