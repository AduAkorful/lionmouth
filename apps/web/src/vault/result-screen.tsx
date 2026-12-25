import type { QuestionView } from "@lionmouth/shared";
import { Link } from "wouter";

import { answers } from "../data/keep.ts";
import { whenOf } from "../data/time.ts";
import { explorer } from "../data/words.ts";
import { Countdown, useNow } from "../ui/clock.tsx";
import { CopyButton } from "../ui/copy.tsx";
import { usePage } from "../ui/page.ts";
import { happens } from "./action.ts";
import { AnswerTable } from "./answer-table.tsx";
import { outcomeOf } from "./outcome.ts";
import { ROOM, Scene } from "./scene.tsx";
import { SignedWithBoth } from "./signed-with-both.tsx";
import { StopButton } from "./stop-button.tsx";
import { type Tally, tallyOf } from "./tally.ts";
import { useVaultHere } from "./vault-context.tsx";
import { changedAt, isDone, isWaiting, linkToVault } from "./words.ts";

/** Within this long, the page counts down to it. */
const SOON = 86_400;

/** What the answers added up to, once they are open. */
export function ResultScreen({ question }: { question: QuestionView }) {
  const { vault, people, me } = useVaultHere();
  const now = useNow();
  const tally = tallyOf(question, people);
  const { status } = question;
  const made = question.history.find(({ kind }) => isDone(kind));
  const last = question.history.at(-1);
  const proof = made ?? (status === "asked" ? undefined : last);
  const stoppable = status === "waiting" && me !== null;
  const until = question.waitsUntil ?? now;
  const counting = isWaiting(question, now) && until - now < SOON;
  const { title, says } = outcomeOf(vault, question, tally, now, { stop: !(counting && me) });
  const heading = usePage(question.label, question.id);
  const done =
    status === "done" && question.action
      ? { pay: "paid", call: "called", change: "changed" }[question.action.kind]
      : status === "stopped"
        ? "stopped"
        : null;
  const lost =
    me !== null &&
    tally.missing.includes(me) &&
    answers.find(vault.id, question.id, me.wallet!) !== null;
  const place = people.length > ROOM ? "one-request tall" : "one-request";

  return (
    <main>
      {/* On a phone, what can be stopped comes before the picture of it. */}
      <section className={stoppable ? `${place} urgent` : place}>
        <div className="words">
          <p className="soft">
            {question.label}
            {done && `, ${done} ${whenOf(changedAt(question), now)}`}
          </p>
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          <p className="hidden" role="status">
            {title}
          </p>
          <p>{says}</p>
          {counting && (
            <p className="tally">
              {me ? "You can still stop it for " : `${happens(question.action!).soon} in `}
              <Countdown until={until} />
            </p>
          )}
          {question.problem && status === "waiting" && (
            <p className="note bad">
              <span>{question.problem}</span>
              {question.short && (
                <Link href="/add-money" className="btn slim">
                  Add money
                </Link>
              )}
            </p>
          )}
          {lost && (
            <p className="note bad">
              <span>
                You signed an answer, but it didn't reach the multisig in time, so it didn't count.
              </span>
            </p>
          )}
          {stoppable && (
            <div className="row">
              <StopButton question={question} me={me} />
            </div>
          )}
          {me && status === "done" && <TellNewcomer question={question} />}
          <p className="tally">{score(question, tally, people.length)}</p>
          <SignedWithBoth question={question} />
          <AnswerTable question={question} tally={tally} />
          <div className="row">
            {me && ["no-match", "stopped", "expired", "called-off"].includes(status) && (
              <Link className="btn" href={`/ask?label=${encodeURIComponent(question.label)}`}>
                Ask again
              </Link>
            )}
            {proof && (
              <a
                className={status === "done" ? "btn line" : "link"}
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
        <Scene question={question} tally={tally} />
      </section>
    </main>
  );
}

/** Whoever signs from now on doesn't know that yet, or where. */
export function TellNewcomer({ question: { action, former } }: { question: QuestionView }) {
  const { vault } = useVaultHere();
  if (action?.kind !== "change" || !("signer" in action)) return null;
  const { name, wallet } = action.signer;
  const isTheirs = (signer: { wallet: string }) => signer.wallet === wallet;
  // Someone who only got a new key signed here before.
  if (!vault.signers.some(isTheirs) || former?.signers.some(isTheirs)) return null;
  return (
    <div className="note">
      <span>{name} can sign now, but nobody has told them yet. Send them the link.</span>
      <CopyButton text={linkToVault(vault.id)} className="btn slim line">
        Copy the link for them
      </CopyButton>
    </div>
  );
}

function score(question: QuestionView, tally: Tally, total: number): string {
  const { agreed } = tally;
  return agreed.length > 0
    ? `${agreed.length} of ${total} signatures match`
    : `${question.sealedBy.length} of ${total} signed`;
}
