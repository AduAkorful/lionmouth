import { flawInTerms, neededRange, type SetupTerms } from "@lionmouth/shared";

import { StrKey } from "@stellar/stellar-sdk";

import { draft } from "../data/keep.ts";

const HOUR = 3_600;
export const DAY = 24 * HOUR;

/** A signer, a payee or a contract: a name and an address. */
export interface PersonDraft {
  /** Only tells the rows of a form apart. */
  key: number;
  name: string;
  wallet: string;
}

/** A new vault while it is being filled in. */
export interface VaultDraft {
  name: string;
  signers: PersonDraft[];
  needed: number;
  wait: number;
  assets: string[];
  payees: PersonDraft[];
  contracts: PersonDraft[];
}

let nextKey = Date.now();
export const person = (name = "", wallet = ""): PersonDraft => ({ key: nextKey++, name, wallet });

export const emptyDraft = (): VaultDraft => ({
  name: "",
  signers: [person(), person(), person()],
  needed: 2,
  wait: DAY,
  assets: ["XLM"],
  payees: [person()],
  contracts: [],
});

const KEY = "new-vault";
export const readDraft = (): VaultDraft => ({
  ...emptyDraft(),
  ...draft.read<Partial<VaultDraft>>(KEY, {}),
});
export const keepDraft = (value: VaultDraft | null): void => draft.write(KEY, value);

/** With other signers, another number can be needed. The nearest one that's allowed is kept. */
export function withSigners(draft: VaultDraft, signers: PersonDraft[]): VaultDraft {
  const { min, max } = neededRange(signers.length);
  return { ...draft, signers, needed: Math.min(max, Math.max(min, draft.needed)) };
}

export const isEmpty = ({ name, wallet }: PersonDraft) => !name.trim() && !wallet.trim();
/** A payee or a contract that nobody has begun to fill in is one that isn't wanted. */
const filled = (list: readonly PersonDraft[]) => list.filter((one) => !isEmpty(one));

const tidy = (text: string) => text.trim().replace(/\s+/g, " ");

export const termsOf = ({
  name,
  signers,
  needed,
  wait,
  assets,
  payees,
  contracts,
}: VaultDraft): SetupTerms => ({
  name: tidy(name),
  signers: signers.map(({ name, wallet }) => ({ name: tidy(name), wallet: wallet.trim() || null })),
  needed,
  wait,
  assets,
  payees: filled(payees).map(({ name, wallet }) => ({ name: tidy(name), wallet: wallet.trim() })),
  contracts: filled(contracts).map(({ name, wallet }) => ({
    name: tidy(name),
    address: wallet.trim(),
  })),
});

/** Stands in for payees that haven't been asked for yet, so the rest can be checked already. */
const PLACEHOLDER = { name: "Payee", wallet: StrKey.encodeEd25519PublicKey(new Uint8Array(32)) };

export const STEPS = ["people", "rule", "money", "review"] as const;
export type Step = (typeof STEPS)[number];

/** Something to put right, and the field it is about. */
export interface Problem {
  says: string;
  field: string | null;
}

type List = "signers" | "payees" | "contracts";

export const VAULT_NAME = "vault-name";
/** What a field of a signer, a payee or a contract is called on the page. */
export const fieldOf = (list: List, index: number, part: "name" | "address") =>
  `${list}-${index}-${part}`;

/**
 * The first thing wrong with one step, or null. The steps before it are already right, so whatever
 * the vault's own rules object to belongs to this one.
 */
export function checkStep(step: Step, draft: VaultDraft): Problem | null {
  const terms = termsOf(draft);
  if (step === "people") {
    if (!terms.name) return { says: "Give the multisig a name.", field: VAULT_NAME };
    const nameless = terms.signers.findIndex(({ name }) => !name);
    if (nameless >= 0) {
      const field = fieldOf("signers", nameless, "name");
      return { says: `Signer ${nameless + 1} needs a name.`, field };
    }
    const rest = { wait: DAY, assets: ["XLM"], payees: [PLACEHOLDER], contracts: [] };
    const flaw = flawIn({ ...terms, ...rest }, draft);
    // With the rest filled in, anything about the vault as a whole can only be its name.
    return flaw && { ...flaw, field: flaw.field ?? VAULT_NAME };
  }
  if (step === "money") {
    if (terms.assets.length === 0) return { says: "Pick at least one asset.", field: null };
    for (const [list, what] of [
      ["payees", "Payee"],
      ["contracts", "Contract"],
    ] as const) {
      for (const [index, line] of draft[list].entries()) {
        if (isEmpty(line)) continue;
        const name = tidy(line.name);
        if (!name) {
          return {
            says: `${what} ${index + 1} needs a name.`,
            field: fieldOf(list, index, "name"),
          };
        }
        if (!line.wallet.trim()) {
          return { says: `${name} needs an address.`, field: fieldOf(list, index, "address") };
        }
      }
    }
  }
  return step === "rule" ? null : flawIn(terms, draft);
}

function flawIn(terms: SetupTerms, draft: VaultDraft): Problem | null {
  const flaw = flawInTerms(terms);
  if (!flaw) return null;
  const { says, line } = flaw;
  if (!line) return { says, field: null };
  // Lines that are still empty aren't in the terms, but they are on the page.
  const { list, part } = line;
  const shown = list === "signers" ? draft.signers : draft[list].filter((one) => !isEmpty(one));
  const index = draft[list].indexOf(shown[line.index]!);
  return { says, field: fieldOf(list, index, part) };
}

/** The step to show: the one asked for, or the first that has to be put right before it. */
export function reachable(asked: string | null, draft: VaultDraft): Step {
  const wanted = STEPS.find((step) => step === asked) ?? STEPS[0];
  const before = STEPS.slice(0, STEPS.indexOf(wanted));
  return before.find((step) => checkStep(step, draft)) ?? wanted;
}
