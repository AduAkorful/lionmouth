import type { QuestionView } from "@lionmouth/shared";
import { Link } from "wouter";

import { dateOf, whenOf } from "../data/time.ts";
import { explorer } from "../data/words.ts";
import { useNow } from "../ui/clock.tsx";
import { Face } from "../ui/face.tsx";
import { Headline } from "../ui/money.tsx";
import { usePage } from "../ui/page.ts";
import { Ring, Seats } from "../ui/ring.tsx";
import {
  DID,
  didPass,
  type DrillResult,
  drillOf,
  howSoon,
  inBrief,
  scoreOf,
  tellDrill,
} from "./drill.ts";
import { partsOf } from "./question-parts.ts";
import { ROOM } from "./scene.tsx";
import { SignedWithBoth } from "./signed-with-both.tsx";
import { standingOf } from "./tally.ts";
import { hereAt, useVaultHere } from "./vault-context.tsx";
import { changedAt } from "./words.ts";

export const DRILL_PATH = "/ask?about=drill";

/** How a fire drill went, once its answers are open. */
export function DrillScreen({ question, result }: { question: QuestionView; result: DrillResult }) {
  const { vault, people, me } = useVaultHere();
  const now = useNow();
  const { title, says } = tellDrill(result, vault);
  const heading = usePage(question.label, question.id);
  const proof = question.history.find(({ kind }) => kind === "no-match");
  const isTall = people.length > ROOM;
  return (
    <main>
      <section className={isTall ? "one-request tall" : "one-request"}>
        <div className="words">
          <p className="soft">
            {question.label}, opened {whenOf(changedAt(question), now)}. No money moved.
          </p>
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          <p className="hidden" role="status">
            {title}
          </p>
          {says && <p>{says}</p>}
          <table className="lines answers">
            <caption className="hidden">How each signer did</caption>
            <tbody>
              {result.all.map((one) => {
                const { person, did, took } = one;
                const failed = !didPass(one) && did !== "absent" && did !== "unopened";
                return (
                  <tr key={person.index}>
                    <th scope="row">
                      <span className="who">
                        <Face of={person.wallet!} colour={person.colour} />
                        {person.isMe ? "You" : person.name}
                      </span>
                    </th>
                    <td className={did === "absent" || did === "unopened" ? "soft" : undefined}>
                      {failed ? <mark>{DID[did]}</mark> : DID[did]}
                      {took !== null && <span className="soft small block">{howSoon(took)}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <SignedWithBoth question={question} />
          <div className="row">
            {me && vault.payees.length > 0 && (
              <Link className="btn line" href={DRILL_PATH}>
                Start another drill
              </Link>
            )}
            {proof && (
              <a
                className="link"
                href={explorer.transaction(proof.transaction)}
                target="_blank"
                rel="noreferrer"
              >
                See it on Stellar
              </a>
            )}
            <Link href="/" className="link">
              Back to requests
            </Link>
          </div>
        </div>
        <DrillRing result={result} isTall={isTall} />
      </section>
    </main>
  );
}

/** Whoever passed shares a ring. Whoever failed is still in it, but faint, and woven differently. */
function DrillRing({
  result: { drawn, passed, enough, all },
  isTall,
}: {
  result: DrillResult;
  isTall: boolean;
}) {
  const { vault, people } = useVaultHere();
  const others = people.filter((person) => !passed.includes(person));
  const signed = drawn.sealedBy.length;
  return (
    <div className={isTall ? "scene fade sticky" : "scene fade"}>
      <Ring
        parts={[
          ...partsOf(vault.id, drawn, people, { only: passed, joined: others.length === 0 }),
          ...partsOf(vault.id, drawn, people, { only: others, faded: true }),
        ]}
        count={people.length}
        seats={
          <Seats
            people={people}
            standing={(person) => standingOf(drawn, person)}
            words={(person) => {
              const one = all[people.indexOf(person)]!;
              return one.did === "absent" ? DID.absent : didPass(one) ? "Right" : "Wrong";
            }}
          />
        }
      >
        <Headline
          of={
            enough !== null
              ? { large: inBrief(enough), small: [`until ${vault.needed} had signed`] }
              : { large: `${signed} of ${people.length}`, small: ["signed"] }
          }
        />
      </Ring>
    </div>
  );
}

/** Where a signer starts a drill, and how the last one went. */
export function Drills() {
  const here = useVaultHere();
  const { vault, me } = here;
  const drills = vault.questions.flatMap((question) => {
    const at = hereAt(here, question);
    const result = drillOf(at.vault, question, at.people);
    return result ? [{ question, result }] : [];
  });
  const last = drills[0];
  const canStart = me !== null && vault.payees.length > 0;
  if (!canStart && !last) return null;
  return (
    <div className="how">
      <p className="soft wide">
        A fire drill shows who can be reached, how fast, and who checks before signing. Everyone
        gets a practice bill, some of them false, and no money moves.
      </p>
      <div className="row">
        {canStart && (
          <Link href={DRILL_PATH} className="btn line slim">
            Start a fire drill
          </Link>
        )}
        {last && (
          <Link href={`/q/${last.question.id}`} className="link">
            {scoreOf(last.result)} on {dateOf(changedAt(last.question))}
          </Link>
        )}
      </div>
    </div>
  );
}
