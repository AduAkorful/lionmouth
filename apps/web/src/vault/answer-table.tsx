import type { QuestionView } from "@lionmouth/shared";
import type { ReactNode } from "react";

import type { Person } from "../data/people.ts";
import { Face } from "../ui/face.tsx";
import { type Fact, factsOf, onlyPays } from "./action.ts";
import { answerOf, type Tally, wasOpened } from "./tally.ts";
import { useVaultHere } from "./vault-context.tsx";

interface Props {
  question: QuestionView;
  tally: Tally;
}

/** What everyone answered, with whatever differs marked. */
export function AnswerTable({ question, tally }: Props) {
  const { vault, people } = useVaultHere();
  const allAgree = tally.agreed.length === people.length;
  if (onlyPays(question)) {
    // Where everyone wrote the same payment, the ring has said all of it already.
    return allAgree && ["done", "waiting"].includes(question.status) ? null : (
      <PaymentTable question={question} tally={tally} />
    );
  }
  return <CallTable question={question} tally={tally} />;
}

/** A payment is short enough to stand in one row. */
function PaymentTable({ question, tally }: Props) {
  const { vault, people } = useVaultHere();
  const all = question.answers.map(({ action }) => factsOf(action, vault));
  /** What the others are measured against: the answer that won, or without one, everyone else's. */
  const others = tally.action ? [factsOf(tally.action, vault)] : all;
  return (
    <Signers question={question} tally={tally} people={people} caption="What each signer answered">
      {(person) =>
        factsOf(answerOf(question, person)!, vault).map(({ value }, index) => (
          <td key={index} className={index === 1 ? "end" : undefined}>
            {others.some((facts) => facts[index]?.value !== value) ? <mark>{value}</mark> : value}
          </td>
        ))
      }
    </Signers>
  );
}

/**
 * A call can have many values. So everything they agree on is said once, and after it only what
 * someone wrote differently.
 */
function CallTable({ question, tally }: Props) {
  const { vault, people } = useVaultHere();
  const all = question.answers.map(({ action }) => factsOf(action, vault));
  const shared = tally.action
    ? factsOf(tally.action, vault)
    : (all[0] ?? []).filter((fact) => all.every((facts) => facts.some((one) => isSame(one, fact))));
  const apart = people.filter((person) => !tally.agreed.includes(person));
  return (
    <>
      {shared.length > 0 && (
        <table className="lines facts">
          <caption>
            {tally.action
              ? question.status === "done"
                ? tally.action.kind === "change"
                  ? "What was changed"
                  : "What was called"
                : "What they signed"
              : "What they agree on"}
          </caption>
          <tbody>
            {shared.map(({ name, value }) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td className="whole">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {apart.length > 0 && (
        <Signers
          question={question}
          tally={tally}
          people={apart}
          caption={tally.action ? "Who didn't sign it" : "What each signer wrote"}
        >
          {(person) => (
            <td colSpan={2} className="whole">
              {factsOf(answerOf(question, person)!, vault)
                .filter((fact) => !shared.some((one) => isSame(one, fact)))
                .map(({ name, value }) => (
                  <p key={name}>
                    <span className="soft">{name}</span>{" "}
                    {/* Where nothing is the same, marking all of it would say nothing. */}
                    {shared.length > 0 ? <mark>{value}</mark> : value}
                  </p>
                ))}
            </td>
          )}
        </Signers>
      )}
    </>
  );
}

const isSame = (a: Fact, b: Fact) => a.name === b.name && a.value === b.value;

interface SignersProps extends Props {
  people: readonly Person[];
  caption: string;
  /** The cells of someone whose answer is known. */
  children: (person: Person) => ReactNode;
}

function Signers({ question, tally, people, caption, children }: SignersProps) {
  return (
    <table className="lines answers">
      <caption className="hidden">{caption}</caption>
      <tbody>
        {people.map((person) => (
          <tr key={person.index}>
            <th scope="row">
              <span className="who">
                <Face of={person.wallet!} colour={person.colour} />
                {person.isMe ? "You" : person.name}
              </span>
            </th>
            {answerOf(question, person) ? (
              children(person)
            ) : (
              <td className="soft" colSpan={2}>
                {!tally.unopened.includes(person)
                  ? "Didn't sign"
                  : wasOpened(question)
                    ? "Signed, but the answer couldn't be opened"
                    : "Signed, but never opened"}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
