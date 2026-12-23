/** The story of the thief demo, for the backend that plays the signers and for the page that tells it. */
import { parseAmount } from "./amount.js";
import { ASSETS } from "./assets.js";

const { decimals } = ASSETS.find(({ code }) => code === "XLM")!;
const xlm = (amount: string): bigint => parseAmount(amount, decimals)!;

/** All amounts are in XLM's smallest unit. */
export const THEFT = {
  /** In the vault's own order. The thief has the key of the last one. */
  signers: ["Ama", "Kofi", "Esi"],
  /** The only payee, and the only contract. */
  payee: "Acme",
  contract: "Pool",
  /** What a new vault has in its pool, and what it holds itself. */
  inPool: xlm("500"),
  inVault: xlm("300"),
  /** What the thief's own wallet starts with, because Stellar has no empty accounts. */
  opening: xlm("1"),
  /** What each of Acme's bills says, and what the thief's copy of it says. */
  bill: xlm("10"),
  falseBill: xlm("400"),
  /** What the signers are told a call takes, and what it takes: one zero more. */
  told: xlm("30"),
  taken: xlm("300"),
  /** How long a decision waits, in seconds. It is the shortest wait a vault can have. */
  wait: 60,
  /**
   * How often one vault can be attacked. INVARIANT: after paying Acme every time, the pool still
   * holds enough for the thief to win.
   */
  attacks: 8,
  /**
   * What it takes to make such a vault: opening the accounts, creating it, putting money in, signing
   * to fill the pool, and filling it.
   */
  steps: 5,
} as const;
