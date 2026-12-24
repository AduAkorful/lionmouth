import { type AttackView, type GameView, type QuestionView, THEFT } from "@lionmouth/shared";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link } from "wouter";

import { peopleOf } from "../data/people.ts";
import { useVault } from "../data/queries.ts";
import { readAccount } from "../data/stellar.ts";
import { explorer, reasonOf } from "../data/words.ts";
import { demoQuestion } from "../landing/demo-question.ts";
import { useNight } from "../rings/night.ts";
import { Countdown, useNow } from "../ui/clock.tsx";
import { Headline, sized } from "../ui/money.tsx";
import { usePage } from "../ui/page.ts";
import { Mark, Ring, Seats } from "../ui/ring.tsx";
import { partsOf, vaultParts } from "../vault/question-parts.ts";
import { Scene } from "../vault/scene.tsx";
import { answerOf, hasSealed, standingOf, tallyOf } from "../vault/tally.ts";
import { useVaultHere, VaultContext } from "../vault/vault-context.tsx";
import { isWaiting, seatWords } from "../vault/words.ts";
import { Choose } from "./choose.tsx";
import { Log } from "./log.tsx";
import { Peek } from "./peek.tsx";
import { attackIn, headlineOf, isTheirs, outcomeOf, xlm } from "./story.ts";

type Game = GameView & { vault: string; thief: string };
interface StageProps {
  game: Game;
  attack: AttackView;
  question: QuestionView;
}

/** One visitor and their vault, once it is ready. */
export function Robbery({ game, onNew }: { game: Game; onNew: () => void }) {
  const { vault, error } = useVault(game.vault);
  /** How many attacks there had been when the visitor asked for another. */
  const [moveOnFrom, setMoveOnFrom] = useState(0);
  if (!vault) return <p className="loading">{error ? reasonOf(error) : "Loading"}</p>;

  const people = peopleOf(vault.signers, null);
  const attack = game.attacks.at(-1);
  const question = vault.questions.find(({ id }) => id === attack?.question);
  const choosing = !attack || attack.failed !== null || moveOnFrom === game.attacks.length;
  const opened = question && (question.status !== "asked" || attack?.over);

  return (
    <VaultContext value={{ vault, people, me: null, wallet: null }}>
      <main className="thief">
        {choosing && !game.ended ? (
          <section className="one-request tall">
            <Choose game={game} />
            <Loot game={game} />
          </section>
        ) : opened ? (
          <Outcome
            key={question.id}
            game={game}
            attack={attack!}
            question={question}
            onNext={() => (game.ended ? onNew() : setMoveOnFrom(game.attacks.length))}
          />
        ) : (
          <Running key={game.attacks.length} attack={attack!} question={question} />
        )}
      </main>
    </VaultContext>
  );
}

/** What the thief has, read from Stellar by this browser. */
function useStolen({ thief, attacks }: Game): bigint | null {
  const { data } = useQuery({
    queryKey: ["stolen", thief, attacks.filter(({ over }) => over).length],
    queryFn: async () => (await readAccount(thief)).xlm - THEFT.opening,
    placeholderData: (before) => before,
  });
  return data ?? null;
}

function Loot({ game }: { game: Game }) {
  const { vault, people } = useVaultHere();
  const stolen = useStolen(game);
  const large = stolen === null ? "…" : xlm(stolen).replace(/\sXLM$/, "");
  return (
    <div className="scene sticky">
      <Ring
        count={people.length}
        parts={vaultParts(vault.id, people, true)}
        seats={<Seats people={people} standing={() => "plain"} words={() => "Signer"} />}
      >
        <Headline of={{ large, small: ["XLM stolen"] }} />
      </Ring>
    </div>
  );
}

/** From the first request until the answers open. */
function Running({
  attack,
  question,
}: {
  attack: AttackView;
  question?: QuestionView | undefined;
}) {
  const { vault, people } = useVaultHere();
  const now = useNow();
  const ring = useRef<HTMLDivElement>(null);
  useNight(ring);
  const shown = question ?? demoQuestion({ id: 0, opensAt: now + 1_000 });
  const signed = shown.sealedBy.length;
  const waitedFor = attack.kind === "key" ? 1 : people.length;
  const due = question !== undefined && now >= question.opensAt;
  const heading = usePage("Rob a multisig", "running");

  const [title, says] = !question
    ? ["Your request is on its way", "Stellar needs a few seconds for it."]
    : due
      ? ["Opening", "The key is out. The answers are being opened."]
      : signed < waitedFor
        ? [
            "Each of them answers alone",
            `They have to write what should happen themselves. All the request says is “${question.label}”, and nobody sees what the others write.`,
          ]
        : attack.kind === "key"
          ? [
              "Your answer is in. Theirs aren't",
              "Ama and Kofi see a request called “Urgent refund”, and nothing to approve. They don't know of any refund.",
            ]
          : [
              "Locked, even for you",
              "Everyone has signed, and nobody can open their answers until the time is up. Our server only knows them because it plays the signers here. In a real multisig it can't read them either.",
            ];

  return (
    <section className="one-request">
      <div className="words">
        <p className="soft">{attackIn(attack, people)}</p>
        <h1 ref={heading} tabIndex={-1} aria-live="polite">
          {title}
        </h1>
        <p>{says}</p>
        {question && <Log attack={attack} question={question} people={people} />}
        {question && signed > 0 && !due && (
          <Peek vault={vault.id} question={question} people={people} />
        )}
      </div>
      <div className="scene">
        <Ring
          gap={ring}
          count={people.length}
          parts={partsOf(vault.id, shown, people)}
          seats={
            <Seats
              people={people}
              standing={(person) => (hasSealed(shown, person) ? "signed" : "absent")}
              words={(person) => seatWords(shown, person, { now }).replace(/^Signed .*/, "Signed")}
            />
          }
        >
          {question && !due ? (
            <>
              <span className="num" style={sized(7)}>
                <Countdown until={question.opensAt} />
              </span>
              <span className="cap">until they open</span>
            </>
          ) : (
            <span className="cap">{question ? "Opening" : "Asking"}</span>
          )}
        </Ring>
      </div>
    </section>
  );
}

/** What came of it. */
function Outcome({ game, attack, question, onNext }: StageProps & { onNext: () => void }) {
  const { vault, people } = useVaultHere();
  const now = useNow();
  const { thief, ended } = game;
  const { title, says } = outcomeOf(attack, question, people, thief);
  const heading = usePage("Rob a multisig", `${question.id} ${question.status}`);
  const theirs = isTheirs(question, thief);
  const won = theirs && question.status === "done";
  const counting = isWaiting(question, now);
  const stolen = useStolen(game);

  return (
    <section className="one-request tall">
      <div className="words">
        <p className="soft">{attackIn(attack, people)}</p>
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        <p className="hidden" role="status">
          {title}
        </p>
        <p>{says}</p>
        {attack.refused && (
          <p>
            Then you signed a second answer with Esi's key and handed it in as Ama's. Stellar
            refused it: “{attack.refused}”
          </p>
        )}
        {counting && (
          <p className="tally">
            {theirs ? "You get the money in " : `${THEFT.payee} is paid in `}
            <Countdown until={question.waitsUntil!} />
          </p>
        )}
        <Wrote question={question} thief={thief} />
        {/* While it could still work, there is something to wait for. */}
        {attack.over && (
          <div className="row">
            <button type="button" className="btn" onClick={onNext}>
              {ended ? "Rob another multisig" : "Try something else"}
            </button>
            {won && stolen !== null && (
              <a href={explorer.account(thief)} target="_blank" rel="noreferrer" className="link">
                Your wallet, with {xlm(stolen)} more
              </a>
            )}
          </div>
        )}
        <div className="whole-width">
          <h2>What happened on Stellar</h2>
          <Log attack={attack} question={question} people={people} />
        </div>
        <Link href={`/v/${vault.id}/q/${question.id}`} className="link">
          Open this request in the app
        </Link>
      </div>
      {question.status === "asked" ? (
        <div className="scene sticky">
          <Ring
            count={people.length}
            parts={partsOf(vault.id, question, people)}
            seats={<Seats people={people} standing={() => "signed"} words={() => "Signed"} />}
          >
            <span className="cap">Refused</span>
          </Ring>
        </div>
      ) : (
        <Scene
          question={question}
          tally={tallyOf(question, people)}
          headline={(action) => headlineOf(action, thief)}
        />
      )}
    </section>
  );
}

/** Who wrote what, where the thief's own words stand out. */
function Wrote({ question, thief }: { question: QuestionView; thief: string }) {
  const { people } = useVaultHere();
  if (question.answers.length === 0) return null;
  return (
    <table className="lines">
      <caption className="hidden">What each signer wrote</caption>
      <tbody>
        {people.map((person) => {
          const answer = answerOf(question, person);
          const { large, small } = answer ? headlineOf(answer, thief) : { large: "", small: [] };
          const text = `${large} ${small[0]}`;
          return (
            <tr key={person.index}>
              <th scope="row">
                <span className="who">
                  <Mark person={person} standing={standingOf(question, person)} />
                  {person.name}
                </span>
              </th>
              <td className={answer ? "end" : "end soft"}>
                {!answer ? "Didn't sign" : text.endsWith("you") ? <mark>{text}</mark> : text}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
