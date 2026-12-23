/**
 * Everything that needs Stellar's library or the encryption, which are most of the app's code. No screen
 * needs them to appear, so they are fetched after the first one. The screens take these functions
 * from here, and never from the files that they live in.
 */
import { load } from "../wallet/load.ts";

const calls = () => load(import("./calls.ts"));
const reads = () => load(import("./reads.ts"));
const accounts = () => load(import("../wallet/account.ts"));

type Calls = typeof import("./calls.ts");
type Reads = typeof import("./reads.ts");
type Accounts = typeof import("../wallet/account.ts");

/** Fetches all of it, so it is there by the time someone needs it. */
export const fetchStellar = (): Promise<unknown> =>
  Promise.allSettled([calls(), reads(), accounts()]);

export const writeAsk: Calls["writeAsk"] = async (...all) => (await calls()).writeAsk(...all);
export const writeStop: Calls["writeStop"] = async (...all) => (await calls()).writeStop(...all);
export const writeDeposit: Calls["writeDeposit"] = async (...all) =>
  (await calls()).writeDeposit(...all);
export const writeAccept: Calls["writeAccept"] = async (...all) =>
  (await calls()).writeAccept(...all);
export const send: Calls["send"] = async (...all) => (await calls()).send(...all);

export const readCode: Reads["readCode"] = async (...all) => (await reads()).readCode(...all);
export const sealedHash: Reads["sealedHash"] = async (...all) => (await reads()).sealedHash(...all);
export const findAsked: Reads["findAsked"] = async (...all) => (await reads()).findAsked(...all);
export const compare: Reads["compare"] = async (...all) => (await reads()).compare(...all);
export const compareFacts: Reads["compareFacts"] = async (...all) =>
  (await reads()).compareFacts(...all);

export const readAccount: Accounts["readAccount"] = async (...all) =>
  (await accounts()).readAccount(...all);
export const canReceive: Accounts["canReceive"] = async (...all) =>
  (await accounts()).canReceive(...all);
export const fund: Accounts["fund"] = async (...all) => (await accounts()).fund(...all);
