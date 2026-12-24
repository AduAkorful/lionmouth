/** Puts a change to the vault itself into words. */
import { accountKey, type ActionView, type SignerView, viewKey } from "@lionmouth/shared";

import type { Fact } from "./action.ts";

export type ChangeAction = Extract<ActionView, { kind: "change" }>;

interface Words {
  /** Who or what it is about. */
  who: string;
  /** What is done to them, after "was" or "will be": "added to the payees". */
  done: string;
  /** What the vault does: "add Kwik Print to the payees". */
  act: string;
  /** Where the money, the calls or the signatures go to or come from after it. */
  address: string | null;
}

export function wordsOf(change: ChangeAction): Words {
  switch (change.change) {
    case "add-payee":
      return added(change.name, "to the payees", change.address);
    case "add-contract":
      return added(change.name, "to the contracts", change.address);
    case "add-signer":
      return added(change.signer.name, "as a signer", change.signer.wallet);
    case "remove-payee":
      return removed(change.name, "from the payees");
    case "remove-contract":
      return removed(change.name, "from the contracts");
    case "remove-signer":
      return removed(change.name, "as a signer");
    case "replace-signer": {
      const { name: who, signer } = change;
      const address = signer.wallet;
      return signer.name === who
        ? { who, done: "given new keys", act: `give ${who} new keys`, address }
        : {
            who,
            done: `replaced by ${signer.name}`,
            act: `replace ${who} with ${signer.name}`,
            address,
          };
    }
  }
}

const added = (who: string, where: string, address: string): Words => ({
  who,
  done: `added ${where}`,
  act: `add ${who} ${where}`,
  address,
});

const removed = (who: string, where: string): Words => ({
  who,
  done: `removed ${where}`,
  act: `remove ${who} ${where}`,
  address: null,
});

/** Everything a change says, one line each. */
export function changeFacts(change: ChangeAction): Fact[] {
  switch (change.change) {
    case "add-payee":
    case "add-contract":
      return [
        { name: "Change", value: TITLES[change.change] },
        { name: "Name", value: change.name },
        { name: "Address", value: change.address },
      ];
    case "remove-payee":
    case "remove-contract":
      return [
        { name: "Change", value: TITLES[change.change] },
        { name: "Name", value: change.name },
      ];
    case "add-signer":
      return [
        { name: "Change", value: TITLES[change.change] },
        ...signerFacts(change.signer),
        needed(change.needed),
      ];
    case "remove-signer":
      return [
        { name: "Change", value: TITLES[change.change] },
        { name: "Name", value: change.name },
        needed(change.needed),
      ];
    case "replace-signer":
      return [
        { name: "Change", value: TITLES[change.change] },
        { name: "Who leaves", value: change.name },
        ...signerFacts(change.signer, "Who joins"),
      ];
  }
}

/** What each change is called, wherever one is picked or shown. */
export const TITLES: Record<ChangeAction["change"], string> = {
  "add-payee": "Add a payee",
  "remove-payee": "Remove a payee",
  "add-contract": "Add a contract",
  "remove-contract": "Remove a contract",
  "add-signer": "Add a signer",
  "replace-signer": "Replace a signer",
  "remove-signer": "Remove a signer",
};

const needed = (count: number): Fact => ({ name: "Must match then", value: String(count) });

/** A wallet's own key is spelled out by its address. Any other is worth a line. */
function signerFacts({ name, wallet, key }: SignerView, title = "Name"): Fact[] {
  const own = viewKey(accountKey(wallet));
  return [
    { name: title, value: name },
    { name: "Wallet", value: wallet },
    ...(key.kind === "ml-dsa-65"
      ? [{ name: "Quantum-safe key", value: key.value }]
      : key.value !== own.value
        ? [{ name: "Key", value: key.value }]
        : []),
  ];
}

/** Whether it takes a signer's place away. A signer can only stop one of those in 30 days. */
export const endsPlace = (action: ActionView | null): boolean =>
  action?.kind === "change" &&
  (action.change === "remove-signer" || action.change === "replace-signer");
