import { isDrill, type QuestionView, sayAction } from "@lionmouth/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Link } from "wouter";

import { answerKey, draft as drafts } from "../data/keep.ts";
import type { Person } from "../data/people.ts";
import { whenOf } from "../data/time.ts";
import { list, reasonOf } from "../data/words.ts";
import { AddToCalendar, RemindMe } from "../reminders/remind-me.tsx";
import { Button } from "../ui/button.tsx";
import { Countdown } from "../ui/clock.tsx";
import { CopyButton } from "../ui/copy.tsx";
import { Hint, useHint } from "../ui/hint.tsx";
import { usePage } from "../ui/page.ts";
import { Names, Ring, Seats } from "../ui/ring.tsx";
import { Unbroken } from "../ui/unbroken.tsx";
import { type Flaw, isFlaw } from "./answering.ts";
import { CallFields, CallMouth, useCallAnswer } from "./call-answer.tsx";
import { ChangeFields, ChangeMouth, useChangeAnswer } from "./change-answer.tsx";
import { DrillFields, DrillMouth, useDrillAnswer } from "./drill-answer.tsx";
import { PayFields, PayMouth, usePayAnswer } from "./pay-answer.tsx";
import { partsOf } from "./question-parts.ts";
import { hasSealed, isAboutChange, SEALING_GAP, standingOf } from "./tally.ts";
import { useSeal } from "./use-seal.ts";
import { useVaultHere } from "./vault-context.tsx";
import { linkTo, seatWords } from "./words.ts";

type Kind = "pay" | "call" | "change" | "drill";

/** What a signer can choose from. A drill is one from the start. */
const KINDS: Record<Exclude<Kind, "drill">, string> = {
  pay: "Pay someone",
  call: "Call a contract",
  change: "Change the multisig",
};
const HOW: Record<Kind, string> = {
  pay: "Read your own copy. Type the amount in the middle of the ring, and pick who it pays.",
  call: "Work out for yourself what should be called, and fill it in.",
  change: "Fill in the change yourself.",
  drill: "You got this practice bill. Is it real? Check it the way you would check any other.",
};

const HINT = "answer-hint";

/** Where a signer writes down what the vault should do. Nobody else's answer is shown. */
export function AnswerScreen({ question, me }: { question: QuestionView; me: Person }) {
  const { vault, people } = useVaultHere();
  const key = answerKey(vault.id, question.id, me.wallet!);
  const drilling = isDrill(question);
  const canCall = vault.contracts.length > 0 && !drilling;
  /** What this vault can do as it is now. */
  const kinds = (["pay", "call", "change"] as const).filter(
    (kind) => ({ pay: vault.payees.length > 0, call: canCall, change: true })[kind],
  );
  const [chosen, setChosen] = useState<keyof typeof KINDS | null>(() =>
    drafts.read(`${key}.kind`, null),
  );
  useEffect(() => drafts.write(`${key}.kind`, chosen), [key, chosen]);
  /**
   * Null until a signer has said which, unless it is clear: from what the request is called, or because
   * the vault does only one thing from day to day.
   */
  const usual = kinds.filter((kind) => kind !== "change");
  const likely = isAboutChange(question.label)
    ? "change"
    : usual.length < 2
      ? (usual[0] ?? kinds[0] ?? null)
      : null;
  const kind: Kind | null = drilling ? "drill" : chosen && kinds.includes(chosen) ? chosen : likely;
  const pay = usePayAnswer(`${key}.pay`);
  const call = useCallAnswer(`${key}.call`);
  const change = useChangeAnswer(`${key}.change`);
  const drill = useDrillAnswer(`${key}.drill`, question, me);
  const answer = kind && { pay, call, change, drill }[kind];
  /** Whether the fields can be longer than the ring is high. */
  const isTall = canCall || kind === "change" || kind === "drill";

  const [hint, setHint] = useHint();
  const [flaw, setFlaw] = useState<Flaw | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const seal = useSeal(question, me, setStep);
  const heading = usePage(question.label);
  const say = (flaw: Flaw | null) => {
    setHint(flaw?.says ?? null);
    setFlaw(flaw);
  };

  const closesAt = question.opensAt - SEALING_GAP;
  const others = people.filter((person) => !person.isMe && !hasSealed(question, person));
  const ready = answer?.read();
  const action = ready && !isFlaw(ready) ? ready : null;
  const form = { flaw, onFlaw: say, hint: HINT };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (step) return;
    const read = answer?.read() ?? {
      field: "answer-kind",
      says: "Pick first what should happen.",
    };
    if (isFlaw(read)) {
      say(read);
      if (read.field) document.getElementById(read.field)?.focus();
      return;
    }
    say(null);
    try {
      await seal(read);
      answer?.forget();
    } catch (error) {
      say({ field: null, says: reasonOf(error) });
    } finally {
      setStep(null);
    }
  };

  return (
    <main>
      <form
        className={isTall ? "one-request form tall" : "one-request form"}
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <div className="title">
          <h1 ref={heading} tabIndex={-1}>
            <Unbroken>{question.label}</Unbroken>
          </h1>
          <p className="soft">
            Sign within <Countdown until={closesAt} />. The answers open {whenOf(question.opensAt)}.
          </p>
          <p>
            {kind ? HOW[kind] : "Work out for yourself what should happen, and fill it in."} Don't
            compare with anyone first.
          </p>
        </div>
        <div className={isTall ? "scene sticky" : "scene"}>
          <Ring
            field={kind === "pay"}
            parts={partsOf(vault.id, question, people, {
              draft: answer?.draft ?? { text: "", complete: false },
            })}
            count={people.length}
            seats={
              <Seats
                people={people}
                standing={(person) => standingOf(question, person)}
                words={(person) => seatWords(question, person, { signing: true })}
              />
            }
          >
            {kind === "pay" ? (
              <PayMouth pay={pay} {...form} />
            ) : kind === "call" ? (
              <CallMouth call={call} />
            ) : kind === "change" ? (
              <ChangeMouth change={change} />
            ) : kind === "drill" ? (
              <DrillMouth drill={drill} />
            ) : (
              <span className="cap">What should happen?</span>
            )}
          </Ring>
        </div>
        <div className="words">
          <Names people={people} />
          <fieldset className="fields" disabled={step !== null}>
            {kinds.length > 1 && !drilling && (
              <div className="pair" role="radiogroup" aria-label="What should happen">
                {kinds.map((one, index) => (
                  <label className="pick" key={one}>
                    <input
                      id={index === 0 ? "answer-kind" : undefined}
                      type="radio"
                      name="kind"
                      checked={kind === one}
                      onChange={() => {
                        setChosen(one);
                        say(null);
                      }}
                    />
                    <b>{KINDS[one]}</b>
                  </label>
                ))}
              </div>
            )}
            {kind === "pay" && <PayFields pay={pay} {...form} />}
            {kind === "call" && <CallFields call={call} {...form} />}
            {kind === "change" && <ChangeFields change={change} {...form} />}
            {kind === "drill" && <DrillFields drill={drill} {...form} />}
          </fieldset>
          <p className="says">
            {action ? (
              <>
                Your wallet will ask you to sign:{" "}
                <b>
                  {question.label}: {sayAction(action, vault.assets)}.
                </b>{" "}
                Then it asks once more, to hand the locked answer in.
                {answer?.note && ` ${answer.note}`}
              </>
            ) : drilling ? (
              "No money moves, whatever you sign. Everyone has a different bill."
            ) : (
              `It happens if at least ${vault.needed} of the ${people.length} of you sign exactly the same answer.`
            )}
          </p>
          <div className="row">
            <Button type="submit" className="btn" busy={step !== null}>
              Sign and seal
            </Button>
            <Link href="/" className="link">
              Not now
            </Link>
          </div>
          <Hint id={HINT} busy={step}>
            {hint}
          </Hint>
          <RemindMe wallet={me.wallet!}>
            <AddToCalendar question={question} answered={false} />
          </RemindMe>
          {question.askedBy === me.wallet && others.length > 0 && (
            <div className="note">
              <span>
                You asked for this. Lionmouth only reminds signers who turned that on, so tell{" "}
                {list(others.map(({ name }) => name))}.
              </span>
              <CopyButton text={linkTo(vault.id, question.id)} className="btn slim line">
                Copy the link for them
              </CopyButton>
            </div>
          )}
        </div>
      </form>
    </main>
  );
}
