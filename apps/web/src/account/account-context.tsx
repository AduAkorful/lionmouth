import type { Key, Signature } from "@lionmouth/shared";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

import { current, signerFor, type Wallet, WalletError } from "../wallet/index.ts";
import { ConnectDialog } from "./connect-dialog.tsx";
import { SignDialog, type SigningRequest } from "./sign-dialog.tsx";

/** Why a wallet is being connected, if it isn't only to look around. */
export interface Connecting {
  /** What a test wallet could be called. */
  name?: string;
  /** Goes on with whatever needed a wallet, once there is one. */
  then?: () => void;
}

interface SigningOptions {
  /** What to look at in these words. A text to sign has codes in it that need explaining. */
  advice?: string;
  /** Closes the window once there is nothing to sign any more. */
  signal?: AbortSignal | undefined;
}

interface Joining {
  signature: Uint8Array;
  /** Null for a wallet that has no quantum-safe key. */
  quantumSafe: Signature | null;
}

interface Account {
  /** Opens the list of wallets. */
  connect: (why?: Connecting) => void;
  /**
   * Shows someone the words they are about to sign, and asks their wallet to sign them with the key
   * that the vault knows them by.
   */
  signAnswer: (text: string, key: Key, options: SigningOptions) => Promise<Signature>;
  /** The same for the words of an invite, with every key the wallet has. */
  signJoin: (text: string, options: SigningOptions) => Promise<Joining>;
  /** `words` says what the transaction does, because wallets describe one in their own way. */
  signTransaction: (
    transaction: string,
    words: string,
    options?: SigningOptions,
  ) => Promise<string>;
}

const AccountContext = createContext<Account | null>(null);

export function useAccount(): Account {
  const account = useContext(AccountContext);
  if (!account) throw new Error("useAccount needs an AccountProvider above it.");
  return account;
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [connecting, setConnecting] = useState<Connecting | null>(null);
  const [signing, setSigning] = useState<SigningRequest | null>(null);

  /**
   * An extension shows the words in its own window. A test wallet has none, so ours stands in for
   * it, and nothing is signed until someone presses the button.
   */
  const ask = useCallback(
    async <T,>(
      words: string,
      kind: { exact: boolean; quantumSafe: boolean },
      sign: (wallet: Wallet) => Promise<T>,
      { advice, signal }: SigningOptions = {},
    ): Promise<T> => {
      const wallet = current();
      if (!wallet) throw new WalletError("not-installed", "Connect a wallet first.");
      const test = wallet.kind === "test";
      let press = () => {};
      let cancel = () => {};
      const pressed = new Promise<void>((resolve) => (press = resolve));
      const cancelled = new Promise<never>((_, reject) => {
        const stop = (reason: string) => () => reject(new WalletError("declined", reason));
        cancel = stop("You closed the window, so nothing was sent.");
        const late = stop("It's too late to sign this.");
        if (signal?.aborted) late();
        signal?.addEventListener("abort", late, { once: true });
      });
      setSigning({ wallet, words, ...kind, advice, onSign: test ? press : null, onCancel: cancel });
      try {
        const signed = test ? pressed.then(() => sign(wallet)) : sign(wallet);
        return await Promise.race([signed, cancelled]);
      } finally {
        setSigning(null);
      }
    },
    [],
  );

  const account = useMemo<Account>(
    () => ({
      connect: (why = {}) => setConnecting(why),
      signAnswer: async (text, key, options) => {
        const wallet = current();
        // Said before the window opens, because pressing the button there couldn't help.
        if (wallet) await signerFor(wallet, key);
        const kind = { exact: true, quantumSafe: key.tag === "MlDsa65" };
        return ask(text, kind, async (wallet) => (await signerFor(wallet, key))(text), options);
      },
      signJoin: (text, options) =>
        ask(
          text,
          { exact: true, quantumSafe: current()?.quantumSafe !== undefined },
          async (wallet) => ({
            signature: await wallet.signMessage(text),
            quantumSafe: (await wallet.quantumSafe?.sign(text)) ?? null,
          }),
          options,
        ),
      signTransaction: (transaction, words, options) =>
        ask(
          words,
          { exact: false, quantumSafe: false },
          (wallet) => wallet.signTransaction(transaction),
          options,
        ),
    }),
    [ask],
  );

  return (
    <AccountContext value={account}>
      {children}
      {connecting && <ConnectDialog why={connecting} onClose={() => setConnecting(null)} />}
      {signing && <SignDialog request={signing} />}
    </AccountContext>
  );
}
