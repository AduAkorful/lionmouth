import type { ActionView, QuestionView, VaultView } from "@lionmouth/shared";
import type { CSSProperties } from "react";

import { Headline } from "../ui/money.tsx";
import { Ring, Seat, Seats } from "../ui/ring.tsx";
import { type Headline as Words, headlineOf } from "./action.ts";
import { agreedParts, partsOf } from "./question-parts.ts";
import { answerOf, standingOf, type Tally, wasOpened } from "./tally.ts";
import { useVaultHere } from "./vault-context.tsx";
import { seatWords } from "./words.ts";

/** With more signers than this, their answers don't fit beside the ring without scrolling. */
export const ROOM = 5;

/** Three answers that don't match fit in a triangle. More of them stand in rows. */
const TRIANGLE: CSSProperties[] = [
  { width: "50%", left: 0, top: "4%" },
  { width: "50%", right: 0, top: "4%" },
  { width: "50%", left: "25%", top: "48%" },
];
const TOP = -Math.PI / 2;

interface SceneProps {
  question: QuestionView;
  tally: Tally;
  /** What stands in the mouth of a ring with this answer. */
  headline?: (action: ActionView, vault: VaultView, all: readonly ActionView[]) => Words;
}

/** Whoever agrees shares a ring. Whoever doesn't is left outside it, with a gap where they'd be. */
export function Scene({ question, tally, headline = headlineOf }: SceneProps) {
  const { vault, people } = useVaultHere();
  const { agreed, differed, unopened, missing, action } = tally;
  const faded = question.status === "stopped" || question.status === "expired";
  const place = people.length > ROOM ? "scene fade sticky" : "scene fade";
  const seats = (
    <Seats
      people={people}
      standing={(person) => standingOf(question, person)}
      words={(person) => seatWords(question, person)}
    />
  );
  const all = question.answers.map(({ action }) => action);
  const inside = (action: ActionView) => !faded && <Headline of={headline(action, vault, all)} />;

  if (!wasOpened(question)) {
    return (
      <div className={place}>
        <Ring parts={partsOf(vault.id, question, people)} count={people.length} seats={seats}>
          <span className="cap">Not opened</span>
        </Ring>
      </div>
    );
  }
  if (!action) {
    const triangle = people.length === 3;
    return (
      <div className={triangle ? "scene fade" : "scene fade rows"}>
        {people.map((person) => {
          const answer = answerOf(question, person);
          return (
            <Ring
              key={person.index}
              style={triangle ? TRIANGLE[person.index] : undefined}
              parts={partsOf(vault.id, question, people, { only: [person], whole: true })}
              count={people.length}
              seats={
                <Seat
                  person={person}
                  at={TOP}
                  standing={standingOf(question, person)}
                  words={seatWords(question, person)}
                />
              }
            >
              {answer ? inside(answer) : <span className="cap">{seatWords(question, person)}</span>}
            </Ring>
          );
        })}
      </div>
    );
  }
  const others = [...differed, ...unopened, ...missing];
  // Whoever didn't sign has an empty place on the ring. There is nothing to draw outside it.
  if (others.length === missing.length) {
    const parts =
      others.length === 0
        ? partsOf(vault.id, question, people, { joined: !faded, faded })
        : agreedParts(vault.id, question, people, agreed, faded);
    return (
      <div className={place}>
        <Ring parts={parts} count={people.length} seats={seats}>
          {inside(action)}
        </Ring>
      </div>
    );
  }
  const alone = others.length === 1 ? others[0]! : null;
  const theirs = alone && answerOf(question, alone);
  return (
    <div className={place}>
      <Ring
        style={{ width: "74%", left: 0, top: 0 }}
        parts={agreedParts(vault.id, question, people, agreed, faded)}
        count={people.length}
        seats={seats}
      >
        {inside(action)}
      </Ring>
      <Ring
        style={{ width: "42%", right: 0, bottom: 0 }}
        parts={partsOf(vault.id, question, people, { only: others, faded, whole: alone !== null })}
      >
        {theirs ? (
          inside(theirs)
        ) : (
          <span className="cap">
            {differed.length > 0
              ? "Don't match"
              : unopened.length > 0 && missing.length > 0
                ? "No answer"
                : seatWords(question, others[0]!)}
          </span>
        )}
      </Ring>
    </div>
  );
}
