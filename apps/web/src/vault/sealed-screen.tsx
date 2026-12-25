import { isDrill, type QuestionView, verdictOf } from "@lionmouth/shared";
import { useQuery } from "@tanstack/react-query";
import { type CSSProperties, useRef, useState } from "react";
import { Link } from "wouter";

import { answers } from "../data/keep.ts";
import type { Person } from "../data/people.ts";
import { sealedHash } from "../data/stellar.ts";
import { byWhen, lengthInWords, whenOf } from "../data/time.ts";
import { list } from "../data/words.ts";
import { AddToCalendar, RemindMe } from "../reminders/remind-me.tsx";
import { useNight } from "../rings/night.ts";
import { Countdown, useNow } from "../ui/clock.tsx";
import { CopyButton } from "../ui/copy.tsx";
import { Face } from "../ui/face.tsx";
import { KeyMark } from "../ui/key-mark.tsx";
import { Headline } from "../ui/money.tsx";
import { usePage } from "../ui/page.ts";
import { Mark, Ring } from "../ui/ring.tsx";
import { testWallets, useTestWallet as switchTo } from "../wallet/index.ts";
import { headlineOf, inShort } from "./action.ts";
import { meansOf, saidOf } from "./drill.ts";
import { partsOf } from "./question-parts.ts";
import { StopButton } from "./stop-button.tsx";
import { answerOf, hasSealed, isLate, isStuck, SEALING_GAP, stageOf, standingOf } from "./tally.ts";
import { useVaultHere } from "./vault-context.tsx";
import { linkTo, seatWords } from "./words.ts";

/**
 * Everyone's answer, locked, until the key comes out. `revealed` counts how many have been opened
 * in front of whoever is watching.
 */
export function SealedScreen({ question, revealed }: { question: QuestionView; revealed: number }) {
  const { vault, people, me } = useVaultHere();
  const now = useNow();
  const first = useRef<HTMLDivElement>(null);
  const heading = usePage(question.label);
  useNight(first);

  const signed = question.sealedBy.length;
  const isOpen = question.status !== "asked";
  const due = now >= question.opensAt;
  const late = isLate(question, now);
  const stuck = isStuck(question, now);
  const mine = me && hasSealed(question, me);
  const taking = stageOf(question, now) === "sealing";
  const drilling = isDrill(question);
  const missing = people.filter((person) => !person.isMe && !hasSealed(question, person));
  const lost = me && !mine && !taking && answers.find(vault.id, question.id, me.wallet!) !== null;
  /** Until its turn comes, an answer that has arrived is still drawn as a sealed one. */
  const hidden: QuestionView = { ...question, status: "asked" as const, answers: [] };
  const all = question.answers.map(({ action }) => action);
  const isShown = (person: Person) => isOpen && person.index < revealed;

  return (
    <main>
      <section className="wait">
        <p className="soft">
          {signed} of {people.length} signed. {question.label}{" "}
          {isOpen || due ? "" : `opens ${whenOf(question.opensAt, now)}, in`}
        </p>
        <h1 ref={heading} tabIndex={-1} className="clock num" aria-describedby="sealed-says">
          {late && question.short ? (
            "Not done yet"
          ) : late && (stuck || question.problem) ? (
            "Not opened yet"
          ) : isOpen || due ? (
            "Opening"
          ) : (
            <Countdown until={question.opensAt} />
          )}
        </h1>
        <p className={late ? "wide" : "soft wide"} role="status" id="sealed-says">
          {isOpen || (due && !late)
            ? "The key is out. Opening the answers."
            : late
              ? (question.problem ??
                (stuck
                  ? `Lionmouth keeps trying until ${whenOf(question.expiresAt, now)}. If you'd rather ask again, stop this one first. Otherwise both could go ahead.`
                  : "This is taking longer than usual. It opens as soon as it can."))
              : `${mine ? "Your answer is locked. " : ""}The key that opens all of them comes out when this reaches zero. Until then nobody can read them, and that includes us.`}
        </p>
        {!isOpen && !due && (
          <p className="soft wide">
            {drilling
              ? "Then everyone sees who answered, how fast, and who got it right. No money moves."
              : `If every signer wrote the same, it happens at once. If enough match but someone differs or doesn't answer, or it changes the multisig itself, it waits ${lengthInWords(vault.wait)}, and any one signer can stop it.`}
          </p>
        )}
        {mine && !isOpen && !due && (
          <RemindMe wallet={me.wallet!}>
            <AddToCalendar question={question} answered />
          </RemindMe>
        )}
        {late && (question.short || (stuck && me)) && (
          <div className="row centred">
            {question.short && (
              <Link href="/add-money" className="btn">
                Add money
              </Link>
            )}
            {stuck && me && <StopButton question={question} me={me} />}
          </div>
        )}
        {lost && !isOpen && (
          <p className="note bad">
            <span>
              You signed an answer, but it didn't reach the multisig in time. It won't count.
            </span>
          </p>
        )}
        {me && !mine && !lost && !isOpen && !due && !taking && (
          <p className="wide">It's too late to answer this one: it is about to open.</p>
        )}
        {mine && taking && missing.length > 0 && (
          <div className="note">
            <span>
              Tell {list(missing.map(({ name }) => name))} to answer before{" "}
              {byWhen(question.opensAt - SEALING_GAP, now)}. Lionmouth only reminds signers who
              turned that on.
            </span>
            <CopyButton text={linkTo(vault.id, question.id)} className="btn slim line">
              Copy the link for them
            </CopyButton>
          </div>
        )}
        <div className={people.length > 6 ? "each many" : "each"} style={columns(people.length)}>
          {people.map((person) => {
            const shown = isShown(person);
            const answer = shown ? answerOf(question, person) : null;
            const seat = { vault: vault.id, question: question.id, wallet: person.wallet! };
            const headline =
              answer &&
              (drilling ? saidOf(verdictOf(seat, answer)) : headlineOf(answer, vault, all));
            const view = shown ? question : hidden;
            const standing = standingOf(hidden, person);
            return (
              <div key={person.index}>
                <Ring
                  gap={person.isMe || (!me && person.index === 0) ? first : undefined}
                  parts={partsOf(vault.id, view, people, { only: [person], whole: true })}
                >
                  {headline && <Headline of={headline} />}
                </Ring>
                <b>
                  <Face of={person.wallet!} colour={person.colour} />
                  {person.isMe ? "You" : person.name}
                  {person.hasKey && <KeyMark colour={person.colour} />}
                </b>
                <span className="soft small state">
                  {!shown && <Mark person={person} standing={standing} />}
                  {headline ? inShort(headline) : seatWords(view, person, { now })}
                </span>
              </div>
            );
          })}
        </div>
        {!isOpen && mine && <OwnAnswer question={question} me={me} />}
        {taking && <PlayOthers question={question} />}
        {!isOpen && (
          <Link href="/" className="link">
            Back to requests
          </Link>
        )}
      </section>
    </main>
  );
}

/** Rows of rings as even as they can be. */
function columns(count: number) {
  const wide = count <= 5 ? count : count <= 10 ? Math.ceil(count / 2) : 5;
  return { "--wide": wide } as CSSProperties;
}

/** Someone trying Lionmouth alone can answer for the test wallets they made as well. */
function PlayOthers({ question }: { question: QuestionView }) {
  const { people } = useVaultHere();
  const here = new Set(testWallets().map(({ address }) => address));
  const left = people.filter(
    ({ isMe, wallet }) =>
      !isMe && wallet && here.has(wallet) && !question.sealedBy.includes(wallet),
  );
  if (left.length === 0) return null;
  return (
    <div className="row centred">
      <span className="soft">Trying this alone?</span>
      {left.map(({ index, name, wallet }) => (
        <button
          key={index}
          type="button"
          className="btn line slim"
          onClick={() => switchTo(wallet!)}
        >
          Answer as {name}
        </button>
      ))}
    </div>
  );
}

/**
 * What someone signed, for their eyes only. It never left this browser unlocked. The vault may hold
 * another answer, if they answered in a second browser as well, so that is checked first.
 */
function OwnAnswer({ question, me }: { question: QuestionView; me: Person }) {
  const { vault } = useVaultHere();
  const [shown, setShown] = useState(false);
  const wallet = me.wallet!;
  const answer = answers.find(vault.id, question.id, wallet);
  const { data: held } = useQuery({
    queryKey: ["sealed", vault.id, question.id, wallet],
    queryFn: () => sealedHash(vault.id, question.id, wallet),
    enabled: answer !== null,
    staleTime: Infinity,
  });
  if (!answer || !held) return null;
  if (held !== answer.hash) {
    return (
      <p className="soft wide">
        The multisig holds another answer of yours than the one this browser remembers.
      </p>
    );
  }
  return shown ? (
    <p className="wide whole">
      You signed: {answer.says}.{" "}
      {isDrill(question) && `${meansOf(answer.says, me.index, vault.assets[0]!)} `}
      <button type="button" className="link" onClick={() => setShown(false)}>
        Hide it
      </button>
    </p>
  ) : (
    <button type="button" className="link" onClick={() => setShown(true)}>
      Show what you signed
    </button>
  );
}
