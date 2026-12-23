import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { fetchBeacon } from "drand-client";
import {
  Buffer,
  mainnetClient,
  roundAt,
  roundTime,
  timelockDecrypt,
  timelockEncrypt,
  type ChainClient,
} from "tlock-js";

import { readAction, viewAction } from "./actions.js";
import type { Answer } from "./vault/index.js";

export type DrandClient = ChainClient;

/** drand's public randomness network, which publishes a new key every three seconds. */
export const DRAND: DrandClient = mainnetClient();

/** The key that opens an answer isn't published yet, by this computer's clock. */
export class NotYet extends Error {}

/** What is inside a locked answer. */
export type LockedAnswer = Pick<Answer, "action" | "secret">;

/**
 * Encrypts an answer so that nobody, its author included, can read it from this copy before
 * `opensAt`, in seconds since 1970.
 */
export async function lock(
  { action, secret }: LockedAnswer,
  opensAt: number,
  drand: DrandClient = DRAND,
): Promise<Uint8Array> {
  const plain = JSON.stringify({ action: viewAction(action), secret: bytesToHex(secret) });
  const { round } = await roundFor(opensAt, drand);
  return new TextEncoder().encode(await timelockEncrypt(round, Buffer.from(plain), drand));
}

/** The first key drand publishes at or after `opensAt`, and when it does, in milliseconds. */
async function roundFor(
  opensAt: number,
  drand: DrandClient,
): Promise<{ round: number; publishedAt: number }> {
  const info = await drand.chain().info();
  let round = roundAt(opensAt * 1000, info);
  // drand gives the last key published by that time. Unless it falls exactly on it, that key would
  // open the answer a moment early.
  if (roundTime(info, round) < opensAt * 1000) round += 1;
  return { round, publishedAt: roundTime(info, round) };
}

/** Where drand publishes the key to a question's answers. Until it is out, drand refuses to give it. */
export async function keyAddress(opensAt: number, drand: DrandClient = DRAND): Promise<string> {
  const { round } = await roundFor(opensAt, drand);
  return `${drand.chain().baseUrl}/public/${round}`;
}

/**
 * Fetches and checks the key that opens a question's answers, and returns a client that holds only
 * that key.
 *
 * Throws `NotYet` if the key isn't published yet, and another error if drand can't be reached. Both
 * are reasons to try again, and neither says anything about the answers.
 */
export async function fetchKey(opensAt: number, drand: DrandClient = DRAND): Promise<DrandClient> {
  const { round, publishedAt } = await roundFor(opensAt, drand);
  // With a slow clock, drand may have the key already. But the library that unlocks looks at the clock
  // too, and would refuse every answer as if something were wrong with it.
  if (publishedAt > Date.now()) throw new NotYet("The key to these answers isn't published yet.");
  const beacon = await fetchBeacon(drand, round);
  return {
    // It was checked just now, and checking it takes as long as unlocking an answer.
    options: { ...drand.options, disableBeaconVerification: true },
    chain: () => drand.chain(),
    latest: async () => beacon,
    get: async (wanted) => {
      if (wanted !== round) throw new Error("This answer was locked for a different time.");
      return beacon;
    },
  };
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
  const contents: unknown = JSON.parse(plain.toString("utf8"));
  if (typeof contents !== "object" || contents === null) {
    throw new TypeError("This isn't a locked answer.");
  }
  const { action, secret } = contents as Record<string, unknown>;
  if (typeof secret !== "string" || !/^[0-9a-f]{32}$/.test(secret)) {
    throw new TypeError("This isn't a locked answer.");
  }
  return { action: readAction(action), secret: hexToBytes(secret) };
}
