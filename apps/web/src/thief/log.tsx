import type { AttackView, QuestionView } from "@lionmouth/shared";

import type { Person } from "../data/people.ts";
import { explorer } from "../data/words.ts";
import { eventIn } from "./story.ts";

/** Everything that happened to one request, each with its proof. */
export function Log({
  attack,
  question,
  people,
}: {
  attack: AttackView;
  question: QuestionView;
  people: readonly Person[];
}) {
  const refusals = [
    attack.refused && "You tried to sign as Ama, with Esi's key",
    attack.kind === "zero" &&
      question.problem &&
      "The answers opened, and the multisig tried the call",
  ].filter((text) => typeof text === "string");
  return (
    <ul className="log">
      {question.history.map(({ kind, signer, transaction }) => (
        <li key={`${transaction} ${kind}`}>
          <span>{eventIn(kind, signer, people)}</span>
          <a href={explorer.transaction(transaction)} target="_blank" rel="noreferrer">
            See it<span className="hidden"> on Stellar: {eventIn(kind, signer, people)}</span>
          </a>
        </li>
      ))}
      {refusals.map((text) => (
        <li key={text}>
          <span>{text}</span>
          {/* Stellar tries a call out before it takes it, so what is refused leaves no trace. */}
          <span className="soft">Refused by Stellar</span>
        </li>
      ))}
    </ul>
  );
}
