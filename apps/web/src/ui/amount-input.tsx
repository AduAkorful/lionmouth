import { type ChangeEvent, type Ref, useLayoutEffect, useRef } from "react";

import { sized } from "./money.tsx";

interface AmountInputProps {
  /** Digits and at most one point. It only has commas if someone put them in the wrong places. */
  value: string;
  onChange: (value: string) => void;
  /** Hears why an edit wasn't taken. The box stays as it was. */
  onRefuse: (why: string) => void;
  decimals: number;
  /** For an amount in a ring's mouth, where the letters shrink as it grows. */
  big?: boolean;
  label: string;
  id?: string | undefined;
  inputRef?: Ref<HTMLInputElement>;
  /** The id of the hint that is about this box, while there is one. */
  wrong?: string | undefined;
}

/** Commas go where people expect them, so 5000 and 50000 never look alike. */
export const withCommas = (value: string) =>
  value.includes(",")
    ? value
    : value.replace(/^\d+/, (whole) => whole.replace(/\B(?=(\d{3})+$)/g, ","));

const LONGEST = 15;
const commasIn = (text: string) => text.split(",").length - 1;

/** What the box holds after an edit, or why it stays as it is. */
export type Edit = { value: string } | { refused: string };

const UNCLEAR = { refused: "That isn't one clear amount. Type it, such as 1,250.50." };
const TOO_LONG = { refused: "That is longer than an amount can be." };

/** An amount as it is often copied, such as "1 250.50 USDC", without what isn't the number. */
const bare = (text: string) =>
  text
    .trim()
    .replace(/^\$\s*|\s*(USDC|XLM|USD)$/i, "")
    .replace(/^\d{1,3}(\s\d{3})+(?=\.|$)/, (whole) => whole.replace(/\s/g, ""));

/**
 * What the box holds after an edit. Nothing is ever cut off or guessed, because that would change an
 * amount without anyone noticing: "1E+05" isn't 105.
 *
 * A comma that someone typed stays where they put it until it separates groups of three. In many
 * countries "1250,50" is twelve hundred and fifty and a half, and must not turn into 125,050.
 */
export function editAmount(text: string, before: string, decimals: number): Edit {
  const typed = bare(text);
  if (!/^[\d.,]*$/.test(typed)) return UNCLEAR;
  const ownComma = before.includes(",") || commasIn(typed) > commasIn(withCommas(before));
  if (ownComma && typed.includes(",") && !/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(typed)) {
    return typed.length > LONGEST ? TOO_LONG : { value: typed };
  }
  const [whole = "", fraction, ...more] = typed.replaceAll(",", "").split(".");
  const digits = whole.replace(/^0+(?=\d)/, "");
  if (more.length > 0) return UNCLEAR;
  if (digits.length > LONGEST) return TOO_LONG;
  if (fraction === undefined) return { value: digits };
  return fraction.length > decimals
    ? { refused: `There can be at most ${decimals} digits after the point.` }
    : { value: `${digits || "0"}.${fraction}` };
}

/**
 * A comma we drew isn't there to be deleted. Taking one out means the digit next to it, or the key
 * would do nothing at all.
 */
export function skipComma(
  text: string,
  at: number,
  before: string,
  how: string,
): [text: string, at: number] {
  const ours = !before.includes(",") && withCommas(before).length === text.length + 1;
  if (!ours || text.replaceAll(",", "") !== before) return [text, at];
  if (how === "deleteContentBackward") return [text.slice(0, at - 1) + text.slice(at), at - 1];
  if (how === "deleteContentForward") return [text.slice(0, at) + text.slice(at + 1), at];
  return [text, at];
}

const written = (text: string) => text.replace(/[^\d.]/g, "").length;

/**
 * Where the cursor goes in a box whose commas may have moved. It is counted from the end, because a
 * 0 can appear or go at the start.
 */
export function cursorIn(shown: string, after: number): number {
  let at = shown.length;
  for (let left = after; at > 0 && left > 0; at -= 1) if (shown[at - 1] !== ",") left -= 1;
  return shown[at - 1] === "," ? at - 1 : at;
}

/** The amount in the box, ready to be read, even if it still ends in a point. */
export const finished = (value: string) => value.replace(/\.$/, "");

/** What to change about an amount that can't be read. */
export const amountHint = (value: string) =>
  value.includes(",")
    ? "Use a point for the part after the whole number, such as 1,250.50."
    : /\d/.test(value)
      ? "The amount has to be more than 0."
      : "Type an amount first.";

export function AmountInput(props: AmountInputProps) {
  const { value, onChange, onRefuse, decimals, big, label, id, inputRef, wrong } = props;
  const own = useRef<HTMLInputElement>(null);
  /** Where the cursor belongs once the new amount is drawn. */
  const cursor = useRef<number | null>(null);
  const shown = withCommas(value);

  // A comma that appears or goes would push the cursor to the end.
  useLayoutEffect(() => {
    if (cursor.current !== null && document.activeElement === own.current) {
      own.current?.setSelectionRange(cursor.current, cursor.current);
    }
    cursor.current = null;
  }, [shown]);

  const change = ({ target, nativeEvent }: ChangeEvent<HTMLInputElement>) => {
    const how = (nativeEvent as InputEvent).inputType;
    const [text, at] = skipComma(
      target.value,
      target.selectionStart ?? target.value.length,
      value,
      how,
    );
    // Whatever was pasted brought its own commas. Otherwise most of them are ours.
    const edit = editAmount(text, how === "insertFromPaste" ? "" : value, decimals);
    if ("refused" in edit) {
      onRefuse(edit.refused);
      // The old amount is put back first, which moves the cursor to the end.
      const back = Math.max(0, at - (text.length - shown.length));
      queueMicrotask(() => own.current?.setSelectionRange(back, back));
      return;
    }
    // Commas someone typed don't move by themselves, so the cursor is already in the right place.
    cursor.current = edit.value.includes(",")
      ? null
      : cursorIn(withCommas(edit.value), written(text.slice(at)));
    onChange(edit.value);
  };
  return (
    <input
      ref={(element) => {
        own.current = element;
        if (typeof inputRef === "function") inputRef(element);
        else if (inputRef) inputRef.current = element;
      }}
      id={id}
      className={`${big ? "num" : "box"}${wrong ? " wrong" : ""}`}
      style={big ? sized(Math.max(4, shown.length)) : undefined}
      inputMode="decimal"
      autoComplete="off"
      placeholder="0"
      aria-label={label}
      aria-invalid={wrong !== undefined}
      aria-describedby={wrong}
      value={shown}
      onChange={change}
    />
  );
}
