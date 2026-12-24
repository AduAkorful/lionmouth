/** What the steps of the form for a new vault have in common. */
import { Field as AnyField, type FieldProps } from "../ui/field.tsx";
import type { VaultDraft } from "./draft.ts";

/** Takes a new draft, or a function of the current one for changes that arrive late. */
export type Change = (next: VaultDraft | ((before: VaultDraft) => VaultDraft)) => void;

export interface StepProps {
  draft: VaultDraft;
  onChange: Change;
}

/** Steps with fields to type in also hear which one has to be put right, by its id. */
export interface FieldStepProps extends StepProps {
  wrong: string | null;
}

/** The id of the message under the form, which a wrong field points at. */
export const HINT = "new-vault-hint";

export const Field = (props: Omit<FieldProps, "hint">) => <AnyField {...props} hint={HINT} />;
