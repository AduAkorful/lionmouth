import { readKey, type Terms, type VaultView } from "@lionmouth/shared";

/**
 * What an answer is checked against while it is written, as this page shows the vault. Before anything
 * is signed, it is checked again with what the vault itself says.
 */
export const termsOf = (vault: VaultView): Terms => ({
  vault: vault.id,
  settings: {
    signers: vault.signers.map(({ name, wallet, key }) => ({ name, wallet, key: readKey(key) })),
    rules: { needed: vault.needed, wait: BigInt(vault.wait) },
    assets: vault.assets,
    contracts: vault.contracts,
  },
  payees: vault.payees,
});
