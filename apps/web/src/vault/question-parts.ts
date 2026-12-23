import { actionKey, type ActionView, type QuestionView } from "@lionmouth/shared";

import { arcOf, FAINT, type Person, rgb } from "../data/people.ts";
import { BLANK, sealed, woven } from "../rings/shapes.ts";
import type { Part } from "../rings/stage.ts";
import { answerOf, hasSealed } from "./tally.ts";

/** What someone has filled in so far. */
export interface Draft {
  /** All of it as text, or nothing while they haven't begun. */
  text: string;
  /** Whether it is a whole answer already. */
  complete: boolean;
}

interface Look {
  /** Which signers' parts to draw. Everyone's, unless this says otherwise. */
  only?: readonly Person[];
  /** Whoever is looking is writing this right now. */
  draft?: Draft;
  /** Draw each part as a whole ring, for when it has a gap of its own. */
  whole?: boolean;
  /** Close the gaps between parts. */
  joined?: boolean;
  /** Nothing came of it, and nobody can change that any more. */
  faded?: boolean;
  /** Sets the same signer's part apart when it is drawn twice, such as the hole they left. */
  as?: string;
}

const partId = (question: QuestionView, person: Person, as = "") =>
  `${question.id}.${person.wallet ?? person.index}${as}`;

/** One part of the ring for each signer: empty, a sealed tangle, or their answer in the open. */
export function partsOf(
  vault: string,
  question: QuestionView,
  people: readonly Person[],
  { only = people, draft, whole = false, joined = false, faded = false, as }: Look = {},
): Part[] {
  return only.map((person): Part => {
    const base = {
      id: `${vault}.${partId(question, person, as)}`,
      ...(!whole && { arc: arcOf(person.index, people) }),
    };
    const own = rgb(person.colour);
    const faint = rgb(FAINT);
    const answer = as ? null : answerOf(question, person);

    if (answer) {
      return {
        ...base,
        shape: woven(seedOf(question, answer)),
        colour: faded ? faint : own,
        alpha: faded ? 0.4 : 0.74,
        joined,
        change: { ms: 1_700, wring: -1.1 },
      };
    }
    // An answer that nobody could unlock stays the tangle it was.
    if (!as && hasSealed(question, person)) {
      return {
        ...base,
        shape: sealed(`${vault}.${partId(question, person)}`),
        colour: faded ? faint : own,
        alpha: 0.66,
        soft: 0.1,
        // Neighbours turn against each other, which keeps the whole from looking like a wheel.
        turn: person.index % 2 === 0 ? 0.05 : -0.04,
        change: { ms: 1_500, wring: 1.5 },
      };
    }
    if (draft && person.isMe) return { ...base, colour: own, ...drawn(question.label, draft) };
    const empty = question.status === "asked" && person.isMe;
    return {
      ...base,
      shape: BLANK,
      colour: empty ? own : faint,
      alpha: empty ? 1 : 0.6,
      sparse: true,
    };
  });
}

/** The ring that whoever agrees shares, with a gap where each of the others would be. */
export const agreedParts = (
  vault: string,
  question: QuestionView,
  people: readonly Person[],
  agreed: readonly Person[],
  faded = false,
): Part[] => [
  ...partsOf(vault, question, people, { only: agreed, faded }),
  ...partsOf(vault, question, people, {
    only: people.filter((person) => !agreed.includes(person)),
    as: "gap",
  }),
];

/** The same shape for the same answer, so people see at once who agrees. */
export const seedOf = ({ label }: QuestionView, answer: ActionView) =>
  `${label}|${actionKey(answer)}`;

/** An answer takes shape while it is written. */
function drawn(
  label: string,
  { text, complete }: Draft,
): Pick<Part, "shape" | "alpha" | "sparse" | "change"> {
  if (!text) return { shape: BLANK, alpha: 1, sparse: true };
  const seed = `${label}|${text}`;
  return complete
    ? { shape: woven(seed), alpha: 0.76, change: { ms: 420, wring: 0 } }
    : { shape: woven(seed, 0.42), alpha: 0.7, change: { ms: 600, wring: 0 } };
}

/** The ring of a vault itself, or of one that is being set up: a part is empty until it's taken. */
export function vaultParts(id: string, people: readonly Person[], joined: boolean): Part[] {
  return people.map((person) => {
    const taken = person.wallet !== null;
    return {
      id: `${id}.${person.index}`,
      shape: taken ? woven("Hello|Lionmouth|1") : BLANK,
      colour: taken ? rgb(person.colour) : rgb(FAINT),
      alpha: taken ? 0.66 : 0.7,
      sparse: !taken,
      joined: joined && taken,
      arc: arcOf(person.index, people),
      change: { ms: 1_400, wring: 1.1 },
    };
  });
}
