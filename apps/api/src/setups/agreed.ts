import { ASSETS, type SeatView, seatKey, type SetupTerms, viewKey } from "@lionmouth/shared";

import type { NewVault } from "../stellar/network.ts";
import type { VaultTerms } from "../stellar/reader.ts";

/** A seat that someone has taken. */
export type TakenSeat = Pick<SeatView, "name" | "quantumSafe"> & { wallet: string };

/** The vault that some terms describe, once every seat is taken. */
export function newVault(terms: SetupTerms, seats: readonly TakenSeat[]): NewVault {
  const { name, needed, wait, assets, payees, contracts } = terms;
  return {
    name,
    signers: seats.map(({ name, wallet, quantumSafe }) => ({
      name,
      wallet,
      key: seatKey(wallet, quantumSafe),
    })),
    rules: { needed, wait: BigInt(wait) },
    assets: assets.map((code) => ({
      code,
      token: ASSETS.find((asset) => asset.code === code)!.token,
    })),
    payees: payees.map(({ name, wallet }) => ({ name, wallet })),
    contracts: contracts.map(({ name, address }) => ({ name, address })),
  };
}

/** Whether a vault on Stellar is exactly the one that was agreed, down to the order of its signers. */
export function isAsAgreed({ settings, payees }: VaultTerms, agreed: NewVault): boolean {
  return plain({ ...settings, payees }) === plain(agreed);
}

/** Everything the signers agree to, always written the same way. */
function plain({ name, signers, rules, assets, payees, contracts }: NewVault): string {
  return JSON.stringify([
    name,
    signers.map(({ name, wallet, key }) => {
      const { ordinary, quantumSafe } = viewKey(key);
      return [name, wallet, ordinary, quantumSafe];
    }),
    [rules.needed, Number(rules.wait)],
    assets.map(({ code, token }) => [code, token]),
    payees.map(({ name, wallet }) => [name, wallet]),
    contracts.map(({ name, address }) => [name, address]),
  ]);
}
