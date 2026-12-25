/**
 * The hash of the vault's code. The backend and the app only work with vaults that run it, because a
 * vault's code decides what every call to it means.
 */
export const VAULT_CODE = "6e4a7d7c9a7b9e8e7406773eae5f265b1b09f668b70baac8be4d1ae2dec369c7";

/**
 * A small lending pool on the test network to try calls with, built from `contracts/example-pool`.
 * Every caller has a pool of their own in it, so nobody's settings get in anyone else's way.
 */
export const EXAMPLE_POOL = "CDGRH5PQLVCRQDCVU5SMRJ7DTTF7H4COJ56BZ7GYWRT5I7RXF6JFNR46";

/** Where anyone can look up a transaction, a contract or an account of the network we use. */
export const EXPLORER = "https://stellar.expert/explorer/testnet";
