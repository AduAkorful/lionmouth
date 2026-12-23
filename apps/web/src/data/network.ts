/** Which Stellar network the app is on, and the server it reads from. */
import { PatientServer } from "@lionmouth/shared";
import { Networks } from "@stellar/stellar-sdk";

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const PASSPHRASE = Networks.TESTNET;
export const server = new PatientServer(RPC_URL);

/** The time by Stellar's clock, which is the one the vault goes by. A device's own can be wrong. */
export async function stellarTime(): Promise<number> {
  const { closeTime } = await server.getLatestLedger();
  return Number(closeTime);
}
