/** What the steps of the form for a new vault have in common. */
import type { ReactNode } from "react";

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
const LONGEST_NAME = 32;

interface FieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** The id of the field that has to be put right. */
  wrong: string | null;
  /** For an address, which is easier to compare in letters of one width. */
  address?: boolean;
  className?: string;
}

/** A field with its name above it. Names stop at what the vault takes, and it says so. */
export function Field(props: FieldProps) {
  const { id, label, value, onChange, placeholder, wrong, address, className = "" } = props;
  const isWrong = wrong === id;
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className={`box${address ? " mono" : ""}${isWrong ? " wrong" : ""}`}
        placeholder={placeholder}
        maxLength={address ? undefined : LONGEST_NAME}
        autoComplete="off"
        spellCheck={address ? false : undefined}
        aria-invalid={isWrong}
        aria-describedby={isWrong ? HINT : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {!address && value.length >= LONGEST_NAME && (
        <p className="small soft" role="status">
          That is as long as a name can be: {LONGEST_NAME} letters.
        </p>
      )}
    </div>
  );
}

/** One of several choices, with a note about it. */
export function Pick(props: {
  name: string;
  checked: boolean;
  onPick: () => void;
  note: string;
  children: ReactNode;
}) {
  return (
    <label className="pick">
      <input type="radio" name={props.name} checked={props.checked} onChange={props.onPick} />
      <b>{props.children}</b>
      <span className="soft small">{props.note}</span>
    </label>
  );
}
