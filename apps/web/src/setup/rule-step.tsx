import { neededRange } from "@lionmouth/shared";

import { lengthOf } from "../data/time.ts";
import { count } from "../data/words.ts";
import { Pick } from "../ui/field.tsx";
import { DAY } from "./draft.ts";
import type { StepProps } from "./step.tsx";

const WAITS = [60, 3_600, DAY, 3 * DAY, 7 * DAY];

/** How many have to match, and how long the vault waits if not everyone does. */
export function RuleStep({ draft, onChange }: StepProps) {
  const total = draft.signers.length;
  const { min, max } = neededRange(total);
  const choices = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <>
      <fieldset>
        <legend>How many signers have to write the same answer?</legend>
        {choices.map((needed) => (
          <Pick
            key={needed}
            name="needed"
            checked={draft.needed === needed}
            onPick={() => onChange({ ...draft, needed })}
            note={
              total - needed === 1
                ? "works with one signer away"
                : `works with ${count(total - needed).toLowerCase()} away`
            }
          >
            {needed} of {total}
          </Pick>
        ))}
      </fieldset>
      <p className="small soft">
        It is always more than half and never everyone, so one lost key can't lock the money.
      </p>
      <fieldset>
        <legend>How long does it wait if a signer differs or doesn't answer?</legend>
        {WAITS.map((wait) => (
          <Pick
            key={wait}
            name="wait"
            checked={draft.wait === wait}
            onPick={() => onChange({ ...draft, wait })}
            note={wait === DAY ? "a good choice for most" : wait === 60 ? "only to try it out" : ""}
          >
            {lengthOf(wait)}
          </Pick>
        ))}
      </fieldset>
      <p className="small soft">
        While it waits, any one signer can stop it. If everyone signs the same answer, it happens at
        once.
      </p>
    </>
  );
}
