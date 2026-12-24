import { parseAmount, type QuestionView } from "@lionmouth/shared";
import { type FormEvent, type RefObject, useEffect, useRef, useState } from "react";
import { Link } from "wouter";

import type { Person } from "../data/people.ts";
import { moneyOf } from "../data/words.ts";
import { useAlive } from "../ui/alive.ts";
import { amountHint, AmountInput, finished } from "../ui/amount-input.tsx";
import { Button } from "../ui/button.tsx";
import { Hint, useHint } from "../ui/hint.tsx";
import { Headline } from "../ui/money.tsx";
import { Mark, Ring, Seats } from "../ui/ring.tsx";
import { headlineOf } from "../vault/action.ts";
import { type Draft, partsOf } from "../vault/question-parts.ts";
import { answerOf, isSame, standingOf, tallyOf } from "../vault/tally.ts";
import { seatWords } from "../vault/words.ts";
import { CENTS, decide, demoQuestion, LABEL, PAYEES, usdc, VAULT } from "./demo-question.ts";
import { WITH_YOU } from "./people.ts";

const REAL = usdc("Acme", "5000");
const FAKE = usdc("Acme", "50000");
/** Long enough to see that all three are sealed. */
const OPENS_AFTER = 2_600;
const TWO_SEALED = demoQuestion({ sealedBy: ["ama", "esi"] });

/** Lets a visitor be the third signer, with no wallet. The rings and the counting are the real ones. */
export function TryIt() {
  const alive = useAlive();
  const [payee, setPayee] = useState("");
  const [amount, setAmount] = useState("");
  const [fooled, setFooled] = useState(true);
  const [question, setQuestion] = useState<QuestionView>(TWO_SEALED);
  const [hint, setHint] = useHint();
  /** Which field the hint is about. */
  const [about, setAbout] = useState<"payee" | "amount" | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const firstPayee = useRef<HTMLInputElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  const sealed = question.sealedBy.includes("kofi") && question.status === "asked";
  const opened = question.status !== "asked";
  const readable = parseAmount(finished(amount), CENTS) !== null;

  useEffect(() => {
    if (!sealed) return;
    const timer = setTimeout(() => {
      setQuestion(
        decide([
          { signer: "ama", action: REAL },
          { signer: "kofi", action: usdc(payee, finished(amount)) },
          { signer: "esi", action: fooled ? FAKE : REAL },
        ]),
      );
    }, OPENS_AFTER);
    return () => clearTimeout(timer);
  }, [sealed, payee, amount, fooled]);
  useEffect(() => {
    // On a phone the result starts above the button that was pressed.
    if (opened) result.current?.focus();
  }, [opened]);

  const say = (text: string | null, field: typeof about = null) => {
    setHint(text);
    setAbout(field);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!readable) {
      field.current?.focus();
      return say(amountHint(amount), "amount");
    }
    if (!payee) {
      firstPayee.current?.focus();
      return say("Pick who gets paid first.", "payee");
    }
    say(null);
    setQuestion(demoQuestion({ sealedBy: ["ama", "esi", "kofi"] }));
  };
  const restart = () => {
    setPayee("");
    setAmount("");
    setQuestion(TWO_SEALED);
  };
  const draft: Draft = {
    text: payee || readable ? `${payee} ${readable ? finished(amount) : ""}` : "",
    complete: payee !== "" && readable,
  };
  const all = tallyOf(question, WITH_YOU).differed.length === 0;

  const answered = PAYEES.filter((name) =>
    question.answers.some(({ action }) => action.kind === "pay" && action.payee === name),
  );
  const words = (person: Person) => {
    const answer = answerOf(question, person);
    if (answer?.kind !== "pay" || all) return seatWords(question, person, { signing: true });
    const money = moneyOf(answer, VAULT.assets);
    return answered.length > 1 ? `${answer.payee}, ${money.replace(" USDC", "")}` : money;
  };

  return (
    <form className="one-request form try" id="try" inert={!alive} onSubmit={submit} noValidate>
      <div className="title">
        {opened ? (
          <Outcome question={question} fooled={fooled} heading={result} />
        ) : (
          <>
            <h2>Be the third signer</h2>
            <p>
              Ama and Esi have signed already. This is your copy of the invoice. Nothing here is
              real, and you don't need a wallet.
            </p>
            <Invoice />
          </>
        )}
      </div>
      <div className="scene">
        <Ring
          field={!opened && !sealed}
          count={3}
          parts={partsOf("demo", question, WITH_YOU, {
            draft,
            joined: question.status === "done",
          })}
          seats={
            <Seats
              people={WITH_YOU}
              standing={(person) => standingOf(question, person)}
              words={words}
            />
          }
        >
          {opened ? (
            question.action ? (
              <Headline of={headlineOf(question.action, VAULT)} />
            ) : (
              <span className="cap">No match</span>
            )
          ) : sealed ? (
            <span className="cap">Locked</span>
          ) : (
            <>
              <AmountInput
                big
                label="Amount in USDC"
                inputRef={field}
                value={amount}
                decimals={CENTS}
                onChange={(value) => {
                  setAmount(value);
                  say(null);
                }}
                onRefuse={(why) => say(why, "amount")}
                wrong={about === "amount" ? "try-hint" : undefined}
              />
              <span className="cap">USDC</span>
            </>
          )}
        </Ring>
      </div>
      <div className="words">
        {opened ? (
          <>
            {/* On a phone, the seats only have room for names. */}
            <table className="lines narrow-only">
              <caption className="hidden">Who wrote what</caption>
              <tbody>
                {WITH_YOU.map((person) => {
                  const answer = answerOf(question, person);
                  if (answer?.kind !== "pay") return null;
                  return (
                    <tr key={person.index}>
                      <th scope="row">
                        <span className="who">
                          <Mark person={person} standing={standingOf(question, person)} />
                          {person.isMe ? "You" : person.name}
                        </span>
                      </th>
                      <td>{answer.payee}</td>
                      <td className="end">{moneyOf(answer, VAULT.assets)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="row">
              <Link className="btn" href="/new">
                Create a real multisig
              </Link>
              <button type="button" className="link" onClick={restart}>
                Try it again
              </button>
            </div>
          </>
        ) : (
          <>
            <fieldset
              disabled={sealed}
              aria-describedby={about === "payee" ? "try-hint" : undefined}
            >
              <legend>Who gets paid?</legend>
              {PAYEES.map((name, index) => (
                <label className="pick" key={name}>
                  <input
                    ref={index === 0 ? firstPayee : undefined}
                    type="radio"
                    name="demo-payee"
                    checked={payee === name}
                    onChange={() => {
                      setPayee(name);
                      say(null);
                    }}
                  />
                  <b>{name}</b>
                </label>
              ))}
            </fieldset>
            <label className="pick lone">
              <input
                type="checkbox"
                checked={fooled}
                disabled={sealed}
                onChange={(event) => setFooled(event.target.checked)}
              />
              <span>Try it with a thief: Esi got a fake copy that says 50,000</span>
            </label>
            <Button type="submit" className="btn" busy={sealed}>
              {sealed ? "Signed and sealed" : "Sign and seal"}
            </Button>
            <Hint id="try-hint" busy={sealed ? "All three are locked. Opening them now." : null}>
              {hint}
            </Hint>
          </>
        )}
      </div>
    </form>
  );
}

function Invoice() {
  return (
    <div className="invoice" aria-label="Your copy of the invoice">
      <p>
        <b>Acme</b>
        <span>{LABEL}</span>
      </p>
      <p>
        <span>4 studio lamps, 1,250 each</span>
        <span>5,000</span>
      </p>
      <p>
        <b>To pay</b>
        <b>5,000 USDC</b>
      </p>
    </div>
  );
}

interface OutcomeProps {
  question: QuestionView;
  fooled: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
}

function Outcome({ question, fooled, heading }: OutcomeProps) {
  const [title, says] = tell(question, fooled);
  return (
    <>
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      <p>{says}</p>
    </>
  );
}

function tell(question: QuestionView, fooled: boolean): [title: string, says: string] {
  const { action, status } = question;
  if (status === "done") {
    return [
      "All three match, so Acme is paid at once",
      "Nobody pressed approve. You each wrote the same payment on your own, and that was enough.",
    ];
  }
  if (!action) {
    return [
      "No two answers match, so nothing is paid",
      "Three people wrote three different payments. The money stays where it is, and everyone can see who wrote what.",
    ];
  }
  const right = isSame(action, REAL);
  if (right && fooled) {
    return [
      "The fake invoice was caught",
      "You and Ama wrote the same answer, and Esi's stands out. The payment waits a day, so you can ask Esi what happened, and any one of you can stop it. With an approve button, the thief would only have needed to fool whoever wrote the payment.",
    ];
  }
  if (right) {
    return [
      "Your answer is the odd one out",
      "Ama and Esi wrote 5,000 to Acme. That is enough, but because you differ, the payment waits a day. If you are right and they aren't, you can stop it.",
    ];
  }
  return [
    "Two of you wrote the wrong amount",
    "You and Esi both wrote 50,000, so that is what the multisig would pay. But Ama differs, so it waits a day first, and Ama alone can stop it.",
  ];
}
