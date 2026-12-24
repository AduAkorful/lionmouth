import {
  Address,
  FeeBumpTransaction,
  scValToNative,
  Transaction,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

import { Refused } from "../errors.ts";
import { PASSPHRASE } from "./network.ts";

/** What signers may ask of their vault through us, and which argument says what question it is about. */
const FUNCTIONS: Readonly<Record<string, number | null>> = { ask: null, seal: 0, stop: 1 };
/** Long enough to approve something in a wallet, short enough that we don't wait on it for hours. */
const LONGEST_LIFE = 5 * 60;

export interface SignedCall {
  transaction: Transaction;
  /** The number of the question it is about, if that already exists. */
  question: number | null;
}

/**
 * Reads a transaction someone has signed, and makes sure it does one thing only: call one allowed
 * function of this vault, or put one of its own tokens into it. We pay its fee, so nobody may use us to
 * pay for anything else.
 */
export function readSignedCall(
  xdr: string,
  vault: string,
  tokens: readonly string[],
  now: number,
): SignedCall {
  const transaction = parse(xdr);
  checkLife(transaction, now);
  const [operation, ...others] = transaction.operations;
  if (
    operation?.type !== "invokeHostFunction" ||
    operation.func.type !== "hostFunctionTypeInvokeContract" ||
    others.length > 0
  ) {
    throw new Refused(
      "NotAllowed",
      "The transaction must make one call to the multisig, and nothing else.",
    );
  }
  const { contractAddress, functionName, args } = operation.func.invokeContract;
  const contract = Address.fromScAddress(contractAddress).toString();
  const name = new TextDecoder().decode(functionName.bytes);
  const values = args.map((arg): unknown => scValToNative(arg));

  if (contract === vault && Object.hasOwn(FUNCTIONS, name)) {
    const question = values[FUNCTIONS[name] ?? -1];
    return { transaction, question: typeof question === "number" ? question : null };
  }
  if (tokens.includes(contract) && name === "transfer") {
    const [from, to, amount] = values;
    if (from === transaction.source && to === vault && typeof amount === "bigint" && amount > 0n) {
      return { transaction, question: null };
    }
  }
  throw new Refused(
    "NotAllowed",
    "The transaction does something other than use this multisig or add money to it.",
  );
}

/** We wait until it is certain what became of a transaction, so that must be soon and only depend on time. */
function checkLife(transaction: Transaction, now: number): void {
  const until = Number(transaction.timeBounds?.maxTime ?? 0);
  if (until === 0 || until > now + LONGEST_LIFE) {
    throw new Refused("NotAllowed", "The transaction must stop being valid within five minutes.");
  }
  if (
    transaction.ledgerBounds ||
    transaction.minAccountSequence ||
    transaction.minAccountSequenceAge ||
    transaction.minAccountSequenceLedgerGap ||
    transaction.extraSigners?.length
  ) {
    throw new Refused(
      "NotAllowed",
      "The transaction may have a time limit, but no other conditions.",
    );
  }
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
