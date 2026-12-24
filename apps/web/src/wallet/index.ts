/**
 * The wallet this browser signs with: a browser extension, or a test wallet.
 */
import * as extensions from "./extensions.ts";
import { slot } from "./slot.ts";
import * as tests from "./test-wallets.ts";
import type { Wallet } from "./wallet.ts";

export { WalletError, type WalletErrorCode } from "./error.ts";
export type { WalletOption } from "./extensions.ts";
export { signerFor, type Wallet } from "./wallet.ts";

/**
 * A new tab starts with the wallet that was used last, and then keeps its own. So someone can play
 * a different signer in each tab, and switching in one never changes who signs in another.
 */
const latest = slot("localStorage", "lionmouth.wallet");
const chosen = slot("sessionStorage", "lionmouth.wallet");
if (chosen.read() === null) chosen.write(latest.read());

const listeners = new Set<() => void>();

/** Browser extensions only, those already installed first. */
export const listWallets = extensions.list;

/** Test wallets made in this browser, oldest first. */
export const testWallets = tests.list;

/** Asks an extension for access, and remembers it. */
export async function connect(id: string): Promise<Wallet> {
  return choose(await extensions.connect(id));
}

/** Makes a wallet with a new key and test XLM, and switches to it. It takes a few seconds. */
export async function makeTestWallet(name: string, quantumSafe = false): Promise<Wallet> {
  return choose(await tests.make(name, quantumSafe));
}

/** The same without switching to it, for someone who isn't a signer yet. */
export async function makeSpareWallet(name: string): Promise<{ name: string; address: string }> {
  const { address } = await tests.make(name, false);
  changed();
  return { name, address };
}

/** Switches to a test wallet made earlier. This isn't a React hook, whatever its name suggests. */
export function useTestWallet(address: string): Wallet {
  const wallet = tests.find(address);
  if (!wallet) throw new RangeError("There is no such test wallet in this browser.");
  return choose(wallet);
}

/** Makes an address that nobody has the key of, to try payments with. It takes a few seconds. */
export const makeTestPayee = tests.makePayee;

/** Forgets a test wallet and its key for good. */
export function removeTestWallet(address: string): void {
  const isCurrent = current()?.address === address;
  tests.remove(address);
  if (isCurrent) disconnect();
  else changed();
}

/**
 * The wallet in use, or null. It opens no window and asks an extension nothing: signing does that.
 * The same wallet is always the same object.
 */
export function current(): Wallet | null {
  const choice = read(chosen.read());
  if (!choice) return null;
  const { kind, address } = choice;
  return kind === tests.TEST ? tests.find(address) : extensions.find(kind, address);
}

/** Stops using the wallet. A test wallet's key is kept, so it can be used again. */
export function disconnect(): void {
  chosen.write(null);
  latest.write(null);
  changed();
}

/** Calls back whenever `current` or `testWallets` may have changed. Returns a way to stop that. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab may have made or removed a test wallet.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function choose(wallet: Wallet): Wallet {
  const { kind, address } = wallet;
  const text = JSON.stringify({ kind, address });
  chosen.write(text);
  latest.write(text);
  changed();
  return wallet;
}

function changed(): void {
  for (const listener of [...listeners]) listener();
}

function read(text: string | null): { kind: string; address: string } | null {
  try {
    const { kind, address } = JSON.parse(text ?? "null") as Record<string, unknown>;
    return typeof kind === "string" && typeof address === "string" ? { kind, address } : null;
  } catch {
    return null;
  }
}
