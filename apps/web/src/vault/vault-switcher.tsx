import { useId, useRef } from "react";
import { Link } from "wouter";

import { useWallet } from "../account/use-wallet.ts";
import { useWalletVaults } from "../data/queries.ts";
import { Face } from "../ui/face.tsx";
import { useVaultHere } from "./vault-context.tsx";

/** The vault's name, which opens a list of the others. */
export function VaultSwitcher() {
  const { vault } = useVaultHere();
  const wallet = useWallet();
  const { data } = useWalletVaults(wallet?.address ?? null);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const others = data?.vaults.filter((other) => other.id !== vault.id) ?? [];
  const close = () => list.current?.hidePopover();
  return (
    <div className="switcher">
      <button type="button" popoverTarget={id} aria-label={`${vault.name}. Switch multisig`}>
        <Face of={vault.id} colour="var(--ink)" />
        <b>{vault.name}</b>
        <svg viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" />
        </svg>
      </button>
      <div id={id} popover="auto" ref={list} className="menu">
        {others.map((other) => (
          <Link key={other.id} href={`~/v/${other.id}`} onClick={close}>
            <Face of={other.id} colour="var(--ink)" />
            <b>{other.name}</b>
            <span className="soft small">
              {other.toSign > 0
                ? `${other.toSign} to sign`
                : `${other.needed} of ${other.signers.length}`}
            </span>
          </Link>
        ))}
        <Link href="~/vaults" onClick={close}>
          All your multisigs
        </Link>
        <Link href="~/new" onClick={close}>
          Create a multisig
        </Link>
      </div>
    </div>
  );
}
