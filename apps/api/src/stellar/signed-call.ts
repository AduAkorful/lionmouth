import { Address, FeeBumpTransaction, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";

import { Refused } from "../errors.ts";
import { PASSPHRASE } from "./network.ts";

/** What signers may send through us with their own signature. */
const FUNCTIONS: ReadonlySet<string> = new Set(["ask"]);
/** Long enough to approve something in a wallet, short enough that we don't wait on it for hours. */
const LONGEST_LIFE = 5 * 60;

/**
 * Reads a transaction a signer has signed, and makes sure it does one thing only: call one allowed
 * function of this vault. We pay its fee, so nobody may use us to pay for anything else.
 */
export function readSignedCall(xdr: string, vault: string, now: number): Transaction {
  const transaction = parse(xdr);
  const [operation, ...others] = transaction.operations;
  if (operation?.type !== "invokeHostFunction" || others.length > 0) {
    throw new Refused(
      "NotAllowed",
      "The transaction must make one call to the vault, and nothing else.",
    );
  }
  const call = operation.func;
  if (
    call.type !== "hostFunctionTypeInvokeContract" ||
    Address.fromScAddress(call.invokeContract.contractAddress).toString() !== vault ||
    !FUNCTIONS.has(new TextDecoder().decode(call.invokeContract.functionName.bytes))
  ) {
    throw new Refused("NotAllowed", "The transaction calls something other than this vault.");
  }
  const until = Number(transaction.timeBounds?.maxTime ?? 0);
  if (until === 0 || until > now + LONGEST_LIFE) {
    throw new Refused("NotAllowed", "The transaction must stop being valid within five minutes.");
  }
  if (until <= now) throw new Refused("SignedTooLate", "This took too long. Please sign again.");
  return transaction;
}

function parse(xdr: string): Transaction {
  let transaction: Transaction | FeeBumpTransaction;
  try {
    transaction = TransactionBuilder.fromXdr(xdr, PASSPHRASE);
  } catch {
    throw new Refused("NotATransaction", "This isn't a Stellar transaction.");
  }
  if (transaction instanceof FeeBumpTransaction) {
    throw new Refused("NotAllowed", "The transaction already has someone paying its fee.");
  }
  return transaction;
}
