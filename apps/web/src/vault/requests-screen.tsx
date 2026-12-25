import { type QuestionView, recordsName, type VaultView } from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";
import type { MouseEvent, ReactNode } from "react";
import { Link, useLocation } from "wouter";

import { api } from "../data/api.ts";
import { arcOf } from "../data/people.ts";
import { byWhen, dateOf, whenOf } from "../data/time.ts";
import { count, list, moneyOf, reasonOf, sentence } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Countdown, useNow } from "../ui/clock.tsx";
import { Face } from "../ui/face.tsx";
import { Hint } from "../ui/hint.tsx";
import { MiniRing } from "../ui/mini-ring.tsx";
import { Headline, sized } from "../ui/money.tsx";
import { usePage } from "../ui/page.ts";
import { Ring, Seats, SignerRow } from "../ui/ring.tsx";
import { saveFile } from "../ui/save-file.ts";
import { Unbroken } from "../ui/unbroken.tsx";
import { deedOf, happens, headlineOf, moneyOut, nounOf, onlyPays } from "./action.ts";
import { drillOf, scoreOf } from "./drill.ts";
import { Holdings } from "./holdings.tsx";
import { agreedParts, partsOf, seedOf } from "./question-parts.ts";
import {
  answerOf,
  hasEmptyLists,
  hasSealed,
  isStuck,
  needsFirstStep,
  stageOf,
  standingOf,
  tallyOf,
  wasOpened,
} from "./tally.ts";
import { hereAt, useVaultHere, type VaultHere } from "./vault-context.tsx";
import { cantAct, changedAt, isHeldUp, isWaiting, seatWords, tooFew } from "./words.ts";

/** Within this long, a card counts down instead of naming the time. */
const SOON = 86_400;
/** With more signers than this, the line above the title counts them instead. */
const NAMED = 5;

export function RequestsScreen() {
  const here = useVaultHere();
  const { vault, people, me } = here;
  const now = useNow();
  const mustSign = (question: QuestionView) =>
    me !== null && stageOf(question, now) === "sealing" && !hasSealed(question, me);
  const rank = (question: QuestionView) =>
    mustSign(question) ? 0 : question.status === "waiting" || isStuck(question, now) ? 1 : 2;

  const open = vault.questions
    .filter(({ status }) => status === "asked" || status === "waiting")
    .sort((a, b) => rank(a) - rank(b) || a.opensAt - b.opensAt);
  const settled = vault.questions.filter((question) => !open.includes(question));
  const toSign = open.filter(mustSign).length;
  const waiting = open.filter((question) => isWaiting(question, now));
  const heldUp = open.filter((question) => isHeldUp(question, now)).length;
  const until = Math.min(...waiting.map(({ waitsUntil }) => waitsUntil!));
  /** The page then says what to do first, with a button for it, so nothing else offers the same. */
  const isNew = vault.questions.length === 0;
  const title =
    !me || isNew
      ? vault.name
      : toSign > 0
        ? `${count(toSign)} ${toSign === 1 ? "request needs" : "requests need"} your signature`
        : waiting.length === 1
          ? `One ${nounOf(waiting[0]!.action)} is waiting. You can stop it until ${byWhen(until, now)}`
          : waiting.length > 1
            ? `${count(waiting.length)} requests are waiting. You can still stop them`
            : heldUp > 0
              ? `${count(heldUp)} ${heldUp === 1 ? "request is" : "requests are"} held up`
              : "Nothing needs your signature";
  const heading = usePage(toSign + waiting.length > 0 && me ? title : vault.name, "requests");
  /** Read out as it changes: what waits, and what was just settled. */
  const news = [...waiting, ...settled.slice(0, 1)].map(
    (question) => `${question.label}: ${newsOf(question, here)}`,
  );
  /** Before anything else, the signers have to agree on whom it can pay or what it can call. */
  const isBare = hasEmptyLists(vault);
  /** A vault that can only pay is of no use without money. A call often needs none. */
  const needsMoney =
    isNew &&
    !isBare &&
    vault.contracts.length === 0 &&
    vault.assets.every(({ balance }) => balance === "0");

  return (
    <main>
      <div className="top">
        <div>
          <Link href="/signers" className="vault">
            <span className="badge">
              {vault.needed}-of-{people.length} multisig
            </span>
            <b>
              {people.length > NAMED
                ? `${people.length} signers`
                : sentence(list(people.map(({ isMe, name }) => (isMe ? "you" : name))))}
            </b>
          </Link>
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          <p className="hidden" role="status">
            {[title, ...news].join(". ")}
          </p>
        </div>
        <div className="held">
          <Holdings assets={vault.assets} />
          {!needsMoney && (
            <Link href="/add-money" className="link">
              Add money
            </Link>
          )}
        </div>
      </div>

      {open.length > 0 && (
        <section
          className={open.length > 2 ? "open" : "open one"}
          aria-label="Requests in progress"
        >
          {open.map((question, index) => (
            <OpenCard
              key={question.id}
              question={question}
              lead={index === 0}
              mustSign={mustSign(question)}
              now={now}
            />
          ))}
        </section>
      )}

      {needsFirstStep(vault) && (
        <section className="empty">
          {isBare ? (
            <>
              <h2>It can't pay anyone yet</h2>
              <p className="soft">
                {me
                  ? "Ask the signers to add the first payee or contract. Each of them writes in the address."
                  : "Its signers haven't added a payee or a contract."}
              </p>
              {me && (
                <Link href="/ask?about=change" className="btn">
                  Ask the signers
                </Link>
              )}
            </>
          ) : needsMoney ? (
            <>
              <h2>The multisig is empty</h2>
              <p className="soft">Put some money in, then ask the signers for the first payment.</p>
              <Link href="/add-money" className="btn">
                Add money
              </Link>
            </>
          ) : (
            <>
              <h2>No requests yet</h2>
              <p className="soft">
                {me
                  ? "Name something that needs doing, and every signer gets asked what exactly that is."
                  : "When a signer asks for something, it shows here."}
              </p>
              {me && (
                <Link href="/ask" className="btn">
                  Ask the signers
                </Link>
              )}
            </>
          )}
        </section>
      )}

      {settled.length > 0 && (
        <section className="ledger">
          <div className="heading">
            <h2>Settled</h2>
            <Records />
          </div>
          {settled.map((question) => (
            <SettledRow key={question.id} question={question} />
          ))}
        </section>
      )}
    </main>
  );
}

function newsOf(question: QuestionView, here: VaultHere): string {
  const { status, action } = question;
  const { vault, people } = hereAt(here, question);
  const drill = drillOf(vault, question, people);
  if (drill) return scoreOf(drill);
  if (status === "done" && action) return deedOf(action, vault.assets).done;
  return status === "waiting" || status === "stopped" ? status : "nothing was done";
}

/** What a team has to keep: who asked, who signed what, when, and the proof of it. */
function Records() {
  const { vault } = useVaultHere();
  const download = useMutation({
    mutationFn: () => api.records(vault.id),
    onSuccess: (records) => saveFile(recordsName(vault), "text/csv", records),
  });
  return (
    <>
      <Button className="link" busy={download.isPending} onClick={() => download.mutate()}>
        {download.isPending ? "Getting the records" : "Download records"}
      </Button>
      <Hint>{download.error && reasonOf(download.error)}</Hint>
    </>
  );
}

interface OpenCardProps {
  question: QuestionView;
  /** The first card is larger: it is the one to deal with now. */
  lead: boolean;
  mustSign: boolean;
  now: number;
}

function OpenCard({ question, lead, mustSign, now }: OpenCardProps) {
  const { vault, people, me } = useVaultHere();
  const [, go] = useLocation();
  const href = `/q/${question.id}`;
  const waiting = question.status === "waiting";
  const due = now >= question.opensAt;
  const stuck = isStuck(question, now);
  const heldUp = isHeldUp(question, now);
  const { agreed } = tallyOf(question, people);
  const total = people.length;
  const matching = `${agreed.length} of ${total} match`;
  const signed = `${question.sealedBy.length} of ${total} signed`;
  const until = question.waitsUntil ?? now;
  const doing = question.action && happens(question.action);
  const [action, says]: [string, ReactNode] = heldUp
    ? ["See what's wrong", `${waiting ? matching : signed}. ${sentence(cantAct(question))}`]
    : waiting && !isWaiting(question, now)
      ? ["Look at it", `${matching}. ${doing!.now} now`]
      : waiting
        ? [
            me ? "Look at it or stop it" : "See why it waits",
            until - now < SOON ? (
              <>
                {matching}. {doing!.soon} in <Countdown until={until} />
              </>
            ) : (
              `${matching}. ${doing!.soon} ${whenOf(until, now)}`
            ),
          ]
        : mustSign
          ? ["Answer and sign", signed]
          : [
              stuck
                ? "See what's wrong"
                : me && hasSealed(question, me)
                  ? "See who signed"
                  : "Look at it",
              signed,
            ];
  // The whole ring is a larger target for the same link, which the keyboard reaches by its button.
  const follow = (event: MouseEvent) => {
    if (!(event.target as Element).closest("a")) go(href);
  };
  return (
    <article className={lead ? "lead" : undefined} onClick={follow}>
      <div className="named">
        <Ring
          parts={
            waiting
              ? agreedParts(vault.id, question, people, agreed)
              : partsOf(vault.id, question, people)
          }
          count={people.length}
          seats={
            <Seats
              people={people}
              repeated
              standing={(person) => standingOf(question, person)}
              words={(person) => seatWords(question, person, { now })}
            />
          }
        >
          {waiting && question.action ? (
            <Headline of={headlineOf(question.action, vault)} />
          ) : due ? (
            <span className="cap">
              {question.short && heldUp
                ? "Not done yet"
                : stuck || heldUp
                  ? "Not opened yet"
                  : "Opening now"}
            </span>
          ) : question.opensAt - now < SOON ? (
            <>
              <span className="num" style={sized(7.4)}>
                <Countdown until={question.opensAt} />
              </span>
              <span className="cap">until it opens</span>
            </>
          ) : (
            <span className="cap">Opens {whenOf(question.opensAt, now)}</span>
          )}
        </Ring>
        <SignerRow people={people} standing={(person) => standingOf(question, person)} />
      </div>
      <h2>
        <Unbroken>{question.label}</Unbroken>
      </h2>
      <p className="tally">{says}</p>
      <Link href={href} className={mustSign ? "btn" : "btn line slim"}>
        {action}
        <span className="hidden">: {question.label}</span>
      </Link>
    </article>
  );
}

function SettledRow({ question }: { question: QuestionView }) {
  const { vault, people } = hereAt(useVaultHere(), question);
  const { action, status } = question;
  const drill = drillOf(vault, question, people);
  const agreed = drill?.passed ?? (status === "done" ? tallyOf(question, people).agreed : []);
  const at = changedAt(question);
  const stopper = people.find(({ wallet }) => wallet === question.stoppedBy);
  const says = drill
    ? scoreOf(drill)
    : status === "done" && action
      ? deedOf(action, vault.assets).brief
      : status === "stopped"
        ? `Stopped by ${stopper?.isMe ? "you" : (stopper?.name ?? "a signer")}`
        : status === "expired"
          ? wasOpened(question)
            ? "It ran out of time"
            : "Nobody opened it in time"
          : status === "called-off"
            ? "Called off when the signers changed"
            : question.sealedBy.length < vault.needed
              ? tooFew(question.sealedBy.length)
              : "The answers didn't match";
  return (
    <Link href={`/q/${question.id}`} className="item">
      <MiniRing
        parts={people.map((person) => {
          const answer = answerOf(drill?.drawn ?? question, person);
          return {
            colour: person.colour,
            seed: answer && seedOf(question, answer),
            ...arcOf(person.index, people),
          };
        })}
      />
      <b>{question.label}</b>
      <span className="payee">{says}</span>
      <span className="who">
        {agreed.map((person) => (
          <span key={person.index}>
            <Face of={person.wallet!} colour={person.colour} />
            {people.length > 5 ? null : person.isMe ? "You" : person.name}
          </span>
        ))}
      </span>
      <span className="num">
        {drill
          ? null
          : status !== "done" || !action
            ? onlyPays(question)
              ? "Not paid"
              : "Not done"
            : action.kind === "pay"
              ? moneyOf(action, vault.assets)
              : action.kind === "change"
                ? "Changed"
                : action.money.length > 0
                  ? moneyOut(action, vault.assets).replace(/ to .*/, "")
                  : "Called"}
      </span>
      <time className="soft" dateTime={new Date(at * 1000).toISOString()}>
        {dateOf(at)}
      </time>
    </Link>
  );
}
