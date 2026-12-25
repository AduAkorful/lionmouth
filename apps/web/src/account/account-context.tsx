import type { Key, QuantumSafeKey, Signature } from "@lionmouth/shared";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

import {
  type Ask,
  current,
  quantumSafeKeyOf,
  signWith,
  type Wallet,
  WalletError,
} from "../wallet/index.ts";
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

interface Account {
  /** Opens the list of wallets. */
  connect: (why?: Connecting) => void;
  /**
   * Shows someone the words they are about to sign, and has them signed with whatever the vault knows
   * them by. A wallet may have to make its quantum-safe key again first.
   */
  signAnswer: (text: string, key: Key, options: SigningOptions) => Promise<Signature>;
  /** The same for the words of an invite, by the wallet alone. */
  signJoin: (text: string, options: SigningOptions) => Promise<Uint8Array>;
  /** Has the wallet make a quantum-safe key, for someone who hasn't used theirs before. */
  makeQuantumSafeKey: () => Promise<QuantumSafeKey>;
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
      wallet: Wallet,
      words: string,
      sign: () => Promise<T>,
      { advice, signal }: SigningOptions = {},
      { exact = true, both = false } = {},
    ): Promise<T> => {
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
      const onSign = test ? press : null;
      setSigning({ wallet, words, exact, both, advice, onSign, onCancel: cancel });
      try {
        return await Promise.race([test ? pressed.then(sign) : sign(), cancelled]);
      } finally {
        setSigning(null);
      }
    },
    [],
  );

  const account = useMemo<Account>(() => {
    /** Has a wallet sign words exactly as it shows them. */
    const asker =
      (wallet: Wallet, options: SigningOptions, both = false): Ask =>
      (words, advice) =>
        ask(
          wallet,
          words,
          () => wallet.signMessage(words),
          { ...options, ...(advice !== null && { advice }) },
          { both },
        );
    return {
      connect: (why = {}) => setConnecting(why),
      signAnswer: async (text, key, options) => {
        const wallet = connected();
        const askForAnswer = asker(wallet, options, key.tag === "Hybrid");
        return signWith(wallet, key, text, asker(wallet, options), askForAnswer);
      },
      signJoin: async (text, options) => asker(connected(), options)(text, null),
      makeQuantumSafeKey: async () => {
        const wallet = connected();
        return quantumSafeKeyOf(wallet, asker(wallet, {}), true);
      },
      signTransaction: async (transaction, words, options) => {
        const wallet = connected();
        const sign = () => wallet.signTransaction(transaction);
        return ask(wallet, words, sign, options, { exact: false });
      },
    };
  }, [ask]);

  return (
    <AccountContext value={account}>
      {children}
      {connecting && <ConnectDialog why={connecting} onClose={() => setConnecting(null)} />}
      {signing && <SignDialog request={signing} />}
    </AccountContext>
  );
}

function connected(): Wallet {
  const wallet = current();
  if (!wallet) throw new WalletError("not-installed", "Connect a wallet first.");
  return wallet;
}
