import type { Action } from "@lionmouth/shared";

import type { Draft } from "./question-parts.ts";

/** Why an answer can't be signed yet, and the id of the field to look at. */
export interface Flaw {
  field: string | null;
  says: string;
}

/** An answer while a signer writes it, whatever it asks the vault to do. */
export interface Answering {
  draft: Draft;
  /** The answer as it stands, or what is still missing. */
  read: () => Action | Flaw;
  /** Something worth knowing before signing it. */
  note: string | null;
  /** Forgets what was typed, once it is handed in. */
  forget: () => void;
}

export const isFlaw = (read: Action | Flaw): read is Flaw => "says" in read;
