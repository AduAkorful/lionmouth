/**
 * Writes what a wallet is asked to sign. Each call is checked before the wallet sees it, so signing
 * it can't do more than its words say.
 */
import { completeCall, parseAmount, type SealedAnswer, vaultErrors } from "@lionmouth/shared";
import {
  Address,
  Asset,
  BASE_FEE,
  FeeBumpTransaction,
  nativeToScVal,
  Operation,
  rpc,
  type Transaction,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";

import { toHex } from "./hex.ts";
import { PASSPHRASE, server, stellarTime } from "./network.ts";
import { reader, sealedHash, trust } from "./reads.ts";

/** Long enough to read a wallet's window. The backend takes nothing that lives past five minutes. */
const TIME_TO_SIGN = 240;

/** A question for the signer's wallet to sign. It costs them nothing: the backend pays the fee. */
export function writeAsk(
  vault: string,
  signer: string,
  label: string,
  opensAt: number,
): Promise<string> {
  return callVault(vault, signer, "ask", { signer, label, opens_at: BigInt(opensAt) });
}

export function writeStop(vault: string, signer: string, question: number): Promise<string> {
  return callVault(vault, signer, "stop", { signer, question });
}

export const ANSWERED = "This wallet has answered already, and an answer can't be changed.";

/**
 * Hands in an answer that is already signed and locked. Returns null if the vault has this very
 * answer, which happens when an earlier try arrived after all.
 */
export async function writeSeal(
  vault: string,
  question: number,
  { answer: { signer }, hash, signature, locked }: SealedAnswer,
): Promise<string | null> {
  const there = await sealedHash(vault, question, signer);
  if (there === toHex(hash)) return null;
  if (there) throw new Error(ANSWERED);
  return callVault(vault, signer, "seal", { question, signer, hash, signature, locked });
}

/**
 * Moves money from someone's own wallet into a vault. The backend pays the fee, which is much higher
 * for the first deposit of an asset than for the next. The token and its decimals come from the
 * vault, so the wallet is asked for the amount that was typed.
 */
export async function writeDeposit(
  vault: string,
  from: string,
  code: string,
  amount: string,
): Promise<string> {
  const assets = await trust(vault);
  const asset = assets.find((asset) => asset.code === code);
  const units = asset && parseAmount(amount, asset.decimals);
  if (!units) throw new Error("The multisig can't take this amount.");
  return write(from, asset.token, "transfer", [
    new Address(from).toScVal(),
    new Address(vault).toScVal(),
    nativeToScVal(units, { type: "i128" }),
  ]);
}

/** Lets a wallet hold an issued asset. Until it does, nobody can send it any. */
export async function writeAccept(wallet: string, code: string, issuer: string): Promise<string> {
  const accept = Operation.changeTrust({ asset: new Asset(code, issuer) });
  return (await transaction(wallet, accept)).toXdr();
}

async function transaction(from: string, operation: xdr.Operation) {
  const [account, time] = await Promise.all([server.getAccount(from), stellarTime()]);
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(operation)
    .setTimebounds(0, time + TIME_TO_SIGN)
    .build();
}

async function callVault(vault: string, signer: string, name: string, args: object) {
  const { spec } = await reader(vault);
  return write(signer, vault, name, spec.funcArgsToScVals(name, args));
}

/**
 * Writes one call to a contract, tries it out on Stellar, and checks what came back. It offers nothing
 * for storage, so it only works once the backend pays for it.
 */
async function write(from: string, contract: string, name: string, args: xdr.ScVal[]) {
  const call = Operation.invokeContractFunction({ contract, function: name, args });
  const draft = await transaction(from, call);
  const tried = await server.simulateTransaction(draft);
  if (rpc.Api.isSimulationError(tried)) throw new Error(refusalIn(tried.error));
  const written = completeCall(draft, tried).toXdr();
  if (!onlyCalls(written, draft)) {
    throw new Error("This would approve more than it says, so it wasn't sent to your wallet.");
  }
  return written;
}

/** Why the vault would refuse a call, for a person who can do something about it. */
const REFUSALS: Partial<Record<string, string>> = {
  AlreadySealed: ANSWERED,
  SealingClosed: "It's too late to answer this one: it is about to open.",
  NotASigner: "This wallet isn't one of the multisig's signers.",
  TextNotAllowed: "The multisig doesn't accept this name. Use letters, digits and single spaces.",
  WrongOpeningTime: "The answers must open between one minute and 14 days from now.",
  NoSuchQuestion: "The multisig has no such request.",
  NotWaiting: "This request is settled already, so there is nothing left to stop.",
  TooEarly: "The answers have ten minutes to open first. After that, any signer can stop this.",
};

function refusalIn(error: string): string {
  const number = Number(/Error\(Contract, #(\d+)\)/.exec(error)?.[1]);
  const name = Object.hasOwn(vaultErrors, number)
    ? vaultErrors[number as keyof typeof vaultErrors].message
    : "";
  return REFUSALS[name] ?? "Stellar refused this. Please try again.";
}

/**
 * Whether a transaction makes exactly the call that was asked for, and approves nothing besides it.
 *
 * A contract can ask for more than the call itself when it is tried out, such as moving the signer's
 * own money, and one signature would approve all of it.
 */
function onlyCalls(written: string, draft: Transaction): boolean {
  const read = TransactionBuilder.fromXdr(written, PASSPHRASE);
  if (read instanceof FeeBumpTransaction || read.operations.length !== 1) return false;
  const [asked] = draft.operations;
  const [operation] = read.operations;
  if (asked?.type !== "invokeHostFunction" || operation?.type !== "invokeHostFunction")
    return false;
  if (operation.source || operation.func.toXdr("base64") !== asked.func.toXdr("base64"))
    return false;
  const { func, auth = [] } = operation;
  if (func.type !== "hostFunctionTypeInvokeContract") return false;
  const call = func.invokeContract.toXdr("base64");
  return (
    auth.length <= 1 &&
    auth.every(
      ({ credentials, rootInvocation: { function: approved, subInvocations } }) =>
        credentials.type === "sorobanCredentialsSourceAccount" &&
        approved.type === "sorobanAuthorizedFunctionTypeContractFn" &&
        approved.contractFn.toXdr("base64") === call &&
        subInvocations.length === 0,
    )
  );
}

const UNSURE =
  "Stellar didn't confirm this in time, and it may still go through. Look at your balance before you try again.";

/**
 * Sends a signed transaction and waits until it is final. Returns its hash. It only says that
 * nothing was sent when that is certain, because someone would then send their money again.
 */
export async function send(signed: string): Promise<string> {
  const unsure = () => {
    throw new Error(UNSURE);
  };
  const { status, hash } = await server
    .sendTransaction(TransactionBuilder.fromXdr(signed, PASSPHRASE))
    .catch(unsure);
  if (status === "ERROR") throw new Error("Stellar refused the transaction. Nothing was sent.");
  if (status === "TRY_AGAIN_LATER") {
    throw new Error("Stellar is busy. Nothing was sent. Please try again in a minute.");
  }
  const result = await server.pollTransaction(hash, { attempts: 60 }).catch(unsure);
  if (result.status === "SUCCESS") return hash;
  if (result.status === "FAILED") {
    throw new Error("The transaction didn't go through. Nothing was sent.");
  }
  return unsure();
}
