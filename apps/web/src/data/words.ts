import { formatAmount, type PaymentView, type VaultView } from "@lionmouth/shared";

/** "GBK3…9WXD". Never enough to send money to, only to recognise. */
export const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** "Ama", "Ama and Kofi", "Ama, Kofi and Esi". */
export function list(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const SMALL = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
/** Small numbers as words, at the start of a sentence. */
export const count = (value: number) => SMALL[value] ?? String(value);

/** An amount in the vault's units as people read it, such as "5,000". */
export function amountOf(payment: PaymentView, assets: VaultView["assets"]): string {
  const asset = assets.find(({ code }) => code === payment.asset);
  return asset ? formatAmount(BigInt(payment.amount), asset.decimals) : payment.amount;
}

/** "5,000 USDC". */
export const moneyOf = (payment: PaymentView, assets: VaultView["assets"]) =>
  `${amountOf(payment, assets)} ${payment.asset}`;

/** What each browser says when a request can't leave it. Stellar's library passes it on as it is. */
const NO_CONNECTION = /^(failed to fetch|load failed|fetch failed|network ?error)/i;
export const isOffline = (error: Error): boolean => NO_CONNECTION.test(error.message);
const UNEXPECTED = "Something went wrong. Please try again.";
export const NO_NETWORK = "The network can't be reached. Check your connection and try again.";

/** What to say when something fails. Anything unexpected gets one plain sentence. */
export function reasonOf(error: unknown): string {
  if (error instanceof Error && error.message.startsWith("Account not found")) {
    return "This wallet is empty, so Stellar doesn't know it yet. Open your account at the top of the page and get test XLM first.";
  }
  if (error instanceof Error && isOffline(error)) return NO_NETWORK;
  // Any other of these is a fault in this app, and says nothing useful to the person reading it.
  if (error instanceof TypeError) return UNEXPECTED;
  if (error instanceof Error && error.message && !/[{}[\]<>]|0x/.test(error.message)) {
    return error.message;
  }
  return UNEXPECTED;
}

const EXPLORER = "https://stellar.expert/explorer/testnet";
export const explorer = {
  transaction: (hash: string) => `${EXPLORER}/tx/${hash}`,
  contract: (id: string) => `${EXPLORER}/contract/${id}`,
  account: (address: string) => `${EXPLORER}/account/${address}`,
};
