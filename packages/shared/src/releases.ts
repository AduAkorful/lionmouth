/**
 * Hashes of the vault code that Lionmouth has released. The backend only works with vaults that run
 * one of these, because a vault's code decides what every call to it means.
 */
export const VAULT_RELEASES: readonly string[] = [
  // 0.3.0
  "6ec0af487aa1f16c383cad16e7d13c9619d951adf991aa11726d7bab74ded74c",
];

/**
 * A small lending pool on the test network to try calls with, built from `contracts/example-pool`.
 * Every caller has a pool of their own in it, so nobody's settings get in anyone else's way.
 */
export const EXAMPLE_POOL = "CDGRH5PQLVCRQDCVU5SMRJ7DTTF7H4COJ56BZ7GYWRT5I7RXF6JFNR46";
