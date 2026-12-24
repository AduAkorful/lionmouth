import type { Key, Signature } from "@lionmouth/shared";
import { Networks } from "@stellar/stellar-sdk";

import { toHex } from "../data/hex.ts";
import { WalletError } from "./error.ts";
import { load } from "./load.ts";
import { readSignature } from "./signature.ts";

/** Whatever signs for the person using the app. Lionmouth never holds a real signer's key. */
export interface Wallet {
  /** "test" for a test wallet, "phone" for one on a phone, or the id of a browser extension. */
  kind: string;
  /** "Test wallet", "xBull" and so on. */
  label: string;
  address: string;
  /** The person's own name for it. Only test wallets have one. */
  name?: string;
  /** A link that opens the wallet's app, if it is on the phone that shows this page. */
  app?: string;
  /** Signs some words as SEP-53 describes. The 64 bytes are already checked against the address. */
  signMessage(text: string): Promise<Uint8Array>;
  /** Signs a transaction for the test network and returns it with the signature, both as base64. */
  signTransaction(xdr: string): Promise<string>;
  /** A second key, for answers only. No extension has one yet, so only test wallets can. */
  quantumSafe?: QuantumSafe;
}

/** A key that a quantum computer couldn't work out from what is public about it. */
export interface QuantumSafe {
  key(): Promise<Key>;
  sign(text: string): Promise<Signature>;
}

/**
 * Signs some words with the key a vault knows this signer by. Throws before the wallet is asked if it
 * doesn't have that key.
 */
export async function signerFor(
  wallet: Wallet,
  key: Key,
): Promise<(text: string) => Promise<Signature>> {
  if (key.tag === "Ed25519") {
    return async (text) => ({ tag: "Ed25519", values: [await wallet.signMessage(text)] });
  }
  const { quantumSafe } = wallet;
  if (!quantumSafe || toHex((await quantumSafe.key()).values[0]) !== toHex(key.values[0])) {
    throw new WalletError(
      "failed",
      "The multisig knows you by a quantum-safe key that this wallet doesn't have. Use the one you joined with.",
    );
  }
  return (text) => quantumSafe.sign(text);
}

/** The same work before anyone has checked it. */
export interface Signer {
  signMessage(text: string): Promise<unknown>;
  signTransaction(xdr: string): Promise<unknown>;
}

/**
 * Checks everything a signer returns before anyone else sees it. A wallet that signs with another
 * key, or signs something else, is then caught here, while its owner can still do something about it.
 */
export function checked(who: Omit<Wallet, keyof Signer>, signer: Signer): Wallet {
  const { label, address } = who;
  const wrongSignature = () =>
    new WalletError(
      "wrong-signature",
      `${label} returned a signature that doesn't fit what you were asked to sign. ` +
        `Update ${label} and try again, or use another wallet.`,
    );

  return {
    ...who,
    async signMessage(text) {
      const signature = readSignature(await signer.signMessage(text));
      const { Keypair } = await load(import("./library.ts"));
      if (!signature || !Keypair.fromPublicKey(address).verifyMessage(text, signature)) {
        throw wrongSignature();
      }
      return signature;
    },
    async signTransaction(xdr) {
      const signed = await signer.signTransaction(xdr);
      const { Keypair, TransactionBuilder } = await load(import("./library.ts"));
      const isSignedFor = (network: string) => {
        try {
          const answer = TransactionBuilder.fromXdr(String(signed), network);
          const hash = answer.hash();
          return (
            String(hash) === String(TransactionBuilder.fromXdr(xdr, network).hash()) &&
            answer.signatures.some(({ signature }) =>
              Keypair.fromPublicKey(address).verify(hash, signature),
            )
          );
        } catch {
          // It isn't a transaction at all.
          return false;
        }
      };
      if (isSignedFor(Networks.TESTNET)) return String(signed);
      if (isSignedFor(Networks.PUBLIC)) {
        throw new WalletError(
          "wrong-network",
          `${label} signed this for Stellar's main network, so it can't be used. ` +
            `Switch ${label} to the test network, or use another wallet.`,
        );
      }
      throw wrongSignature();
    },
  };
}
