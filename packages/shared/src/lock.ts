import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import {
  Buffer,
  mainnetClient,
  roundAt,
  roundTime,
  timelockDecrypt,
  timelockEncrypt,
  type ChainClient,
} from "tlock-js";

import type { Payment } from "./vault/index.js";

/** The largest amount the vault can hold. */
const MAX_AMOUNT = 2n ** 127n - 1n;

export type DrandClient = ChainClient;

/** drand's public randomness network, which publishes a new key every three seconds. */
export const DRAND: DrandClient = mainnetClient();

/** What is inside a locked answer. */
export interface LockedAnswer {
  payment: Payment;
  secret: Uint8Array;
}

/**
 * Encrypts an answer so that nobody, its author included, can read it from this copy before
 * `opensAt`, in seconds since 1970.
 */
export async function lock(
  answer: LockedAnswer,
  opensAt: number,
  drand: DrandClient = DRAND,
): Promise<Uint8Array> {
  const { payment, secret } = answer;
  const plain = JSON.stringify({
    payee: payment.payee,
    asset: payment.asset,
    amount: payment.amount.toString(),
    secret: bytesToHex(secret),
  });
  const info = await drand.chain().info();
  let round = roundAt(opensAt * 1000, info);
  // drand gives the last key published by that time. Unless it falls exactly on it, that key would
  // open the answer a moment early.
  if (roundTime(info, round) < opensAt * 1000) round += 1;
  return new TextEncoder().encode(await timelockEncrypt(round, Buffer.from(plain), drand));
}

/**
 * Decrypts a locked answer. Throws if its time hasn't come or if it isn't an answer. Its contents
 * come from whoever sealed it, so they must still be checked against the sealed hash.
 */
export async function unlock(
  locked: Uint8Array,
  drand: DrandClient = DRAND,
): Promise<LockedAnswer> {
  const plain = await timelockDecrypt(new TextDecoder().decode(locked), drand);
  const fields: unknown = JSON.parse(plain.toString("utf8"));
  if (!isFields(fields)) throw new TypeError("This isn't a locked answer.");
  return {
    payment: { payee: fields.payee, asset: fields.asset, amount: BigInt(fields.amount) },
    secret: hexToBytes(fields.secret),
  };
}

function isFields(
  value: unknown,
): value is Record<"payee" | "asset" | "amount" | "secret", string> {
  if (typeof value !== "object" || value === null) return false;
  const { payee, asset, amount, secret } = value as Record<string, unknown>;
  return (
    typeof payee === "string" &&
    typeof asset === "string" &&
    typeof amount === "string" &&
    /^[1-9]\d{0,38}$/.test(amount) &&
    BigInt(amount) <= MAX_AMOUNT &&
    typeof secret === "string" &&
    /^[0-9a-f]{32}$/.test(secret)
  );
}
