import { useMutation } from "@tanstack/react-query";

import type { ReactNode } from "react";

import { toHex } from "../data/hex.ts";
import { reasonOf, short } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { CopyButton } from "../ui/copy.tsx";
import { madeKey, type Wallet } from "../wallet/index.ts";
import { useAccount } from "./account-context.tsx";

interface Props {
  wallet: Wallet;
  /** What the button says, and what it looks like. */
  children?: ReactNode;
  className?: string;
  /** What can be done with it, once it shows. */
  then?: ReactNode;
}

/**
 * What the others need to know a wallet's quantum-safe key by. Every wallet has one, but it takes a
 * signature to work it out.
 */
export function QuantumSafeKey({ wallet, children = "Show it", className = "link", then }: Props) {
  const { makeQuantumSafeKey } = useAccount();
  const make = useMutation({ mutationFn: makeQuantumSafeKey });
  const key = make.data ?? madeKey(wallet.address);
  if (key) {
    const name = toHex(key.fingerprint);
    return (
      <>
        <span className="mono">{short(name)}</span> <CopyButton text={name}>Copy</CopyButton>
        {then}
      </>
    );
  }
  return (
    <>
      <Button className={className} busy={make.isPending} onClick={() => make.mutate()}>
        {make.isPending ? "Asking your wallet" : children}
      </Button>
      {make.error && (
        <span className="small soft block" role="alert">
          {reasonOf(make.error)}
        </span>
      )}
    </>
  );
}
