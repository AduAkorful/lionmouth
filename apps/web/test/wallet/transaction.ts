import {
  Account,
  Asset,
  BASE_FEE,
  type Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

/** A payment that nobody has signed yet, as base64. */
export function unsigned(from: Keypair, amount = "1"): string {
  return new TransactionBuilder(new Account(from.publicKey(), "1"), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({ destination: from.publicKey(), asset: Asset.native(), amount }),
    )
    .setTimeout(0)
    .build()
    .toXdr();
}

export function sign(xdr: string, key: Keypair, network: string = Networks.TESTNET): string {
  const transaction = TransactionBuilder.fromXdr(xdr, network);
  transaction.sign(key);
  return transaction.toXdr();
}
