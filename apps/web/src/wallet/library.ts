/** What signing takes from large libraries. It is only fetched once there is something to sign. */
export {
  hasSigned,
  hybridKey,
  KEY_SENTENCE,
  quantumSafeKey,
  signedByBoth,
} from "@lionmouth/shared";
export { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
