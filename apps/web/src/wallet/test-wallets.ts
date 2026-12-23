/**
 * Wallets for trying Lionmouth without an extension, and for playing several signers alone.
 *
 * Their secret keys sit in this browser's storage, where any script on this page could read them.
 * That is only acceptable because they work on Stellar's test network, where money is free. This is
 * the only file that handles such a key, and it must never be logged or sent anywhere.
 */
import { ASSETS } from "@lionmouth/shared";
import { Networks } from "@stellar/stellar-sdk";

import { fromHex, toHex } from "../data/hex.ts";
import { fund, send, writeAccept } from "../data/stellar.ts";
import { WalletError } from "./error.ts";
import { load } from "./load.ts";
import { slot } from "./slot.ts";
import { checked, type Wallet } from "./wallet.ts";

export const TEST = "test";

const library = () => load(import("./library.ts"));

interface Kept {
  name: string;
  address: string;
  secret: string;
  /** What its quantum-safe key is made from, in hex, if it has one. */
  seed?: string;
}

const kept = slot("localStorage", "lionmouth.test-wallets");
const wallets = new Map<string, Wallet>();

function read(): Kept[] {
  try {
    const list: unknown = JSON.parse(kept.read() ?? "[]");
    return Array.isArray(list) ? list.filter(isKept) : [];
  } catch {
    return [];
  }
}

function isKept(value: unknown): value is Kept {
  if (typeof value !== "object" || value === null) return false;
  const { name, address, secret, seed } = value as Record<string, unknown>;
  return (
    [name, address, secret].every((field) => typeof field === "string") &&
    (seed === undefined || (typeof seed === "string" && /^[0-9a-f]{64}$/.test(seed)))
  );
}

/** The ones made in this browser, oldest first. */
export function list(): { name: string; address: string }[] {
  return read().map(({ name, address }) => ({ name, address }));
}

/** Always the same object for the same address, or null if there is no such wallet here. */
export function find(address: string): Wallet | null {
  const entry = read().find((entry) => entry.address === address);
  if (!entry) return null;
  const wallet = wallets.get(address) ?? open(entry);
  wallets.set(address, wallet);
  return wallet;
}

/**
 * Makes a key, and a quantum-safe one if that is wanted, and asks Friendbot to put test XLM in its
 * account. Nothing is kept if that fails.
 */
export async function make(name: string, quantumSafe: boolean): Promise<Wallet> {
  const { Keypair } = await library();
  const key = Keypair.random();
  const address = key.publicKey();
  await fund(address);
  const entry: Kept = {
    name,
    address,
    secret: key.secret(),
    ...(quantumSafe && { seed: toHex(crypto.getRandomValues(new Uint8Array(32))) }),
  };
  kept.write(JSON.stringify([...read(), entry]));
  return find(address) ?? open(entry);
}

/**
 * Makes an address to pay to, which can receive these assets. Nobody keeps its key, so what is paid
 * there stays there. It is only for trying things out.
 */
export async function makePayee(codes: readonly string[]): Promise<string> {
  const { Keypair, TransactionBuilder } = await library();
  const key = Keypair.random();
  const address = key.publicKey();
  await fund(address);
  for (const { code, issuer } of ASSETS) {
    if (!issuer || !codes.includes(code)) continue;
    const written = TransactionBuilder.fromXdr(
      await writeAccept(address, code, issuer),
      Networks.TESTNET,
    );
    written.sign(key);
    await send(written.toXdr());
  }
  return address;
}

/** Forgets the key for good. */
export function remove(address: string): void {
  kept.write(JSON.stringify(read().filter((entry) => entry.address !== address)));
}

function open({ name, address, seed }: Kept): Wallet {
  /** Reads the key again each time, so a wallet that was removed can't sign any more. */
  const stored = () => {
    const entry = read().find((entry) => entry.address === address);
    if (!entry) {
      throw new WalletError("failed", `${name} was removed from this browser. Use another wallet.`);
    }
    return entry;
  };
  const key = async () => (await library()).Keypair.fromSecret(stored().secret);
  const pair = async (seed: string) => (await library()).quantumSafePair(fromHex(seed));
  return checked(
    {
      kind: TEST,
      label: "Test wallet",
      name,
      address,
      ...(seed && {
        quantumSafe: {
          key: async () => (await pair(seed)).key,
          sign: async (text) => (await pair(stored().seed ?? "")).sign(text),
        },
      }),
    },
    {
      signMessage: async (text) => (await key()).signMessage(text),
      async signTransaction(xdr) {
        const { TransactionBuilder } = await library();
        const transaction = TransactionBuilder.fromXdr(xdr, Networks.TESTNET);
        transaction.sign(await key());
        return transaction.toXdr();
      },
    },
  );
}
