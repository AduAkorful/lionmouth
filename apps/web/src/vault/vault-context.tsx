import type { QuestionView, VaultView } from "@lionmouth/shared";
import { createContext, useContext } from "react";

import { type Person, peopleOf } from "../data/people.ts";
import { short } from "../data/words.ts";

export interface VaultHere {
  vault: VaultView;
  /** The signers, in the vault's own order. */
  people: Person[];
  /** The signer who is looking, or null if the connected wallet isn't one. */
  me: Person | null;
  /** The address of the connected wallet, whoever that is. */
  wallet: string | null;
}

/** A vault as this wallet sees it. */
export function hereFor(vault: VaultView, wallet: string | null): VaultHere {
  const people = peopleOf(vault.signers, wallet);
  return { vault, people, me: people.find((person) => person.isMe) ?? null, wallet };
}

/**
 * The same vault with the signers who could answer this request, if others have taken over since. Only
 * those who still sign can do anything about it, so nobody else is `me`.
 */
export function hereAt(here: VaultHere, question: QuestionView): VaultHere {
  const { status, former } = question;
  // Whoever signs now is who can still answer or stop it, whatever our backend says.
  if (status === "asked" || status === "waiting") return here;
  const signers = former?.signers ?? here.vault.signers;
  const known = new Set(signers.map(({ wallet }) => wallet));
  // After our backend lost its copy, it can't know who else there was. Their answers are still there.
  const others = [...new Set([...question.sealedBy, ...question.answers.map((one) => one.signer)])]
    .filter((wallet) => !known.has(wallet))
    .map((wallet) => ({ name: `Former signer ${short(wallet)}`, wallet }));
  // Someone may have got their key later, so it only shows where they signed with it.
  const people = peopleOf([...signers, ...others], here.wallet).map((person) => ({
    ...person,
    hasKey: question.signedWithBoth.includes(person.wallet!),
  }));
  return {
    ...here,
    vault: { ...here.vault, needed: former?.needed ?? here.vault.needed },
    people,
    me: here.me && (people.find((person) => person.isMe) ?? null),
  };
}

export const VaultContext = createContext<VaultHere | null>(null);

/** The vault whose screen this is. */
export function useVaultHere(): VaultHere {
  const here = useContext(VaultContext);
  if (!here) throw new Error("useVaultHere needs a vault's screen around it.");
  return here;
}
