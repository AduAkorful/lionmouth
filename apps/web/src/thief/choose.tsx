import { type AttackRequest, type GameView, THEFT } from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, Fragment, useState } from "react";
import { Link } from "wouter";

import { api } from "../data/api.ts";
import { useShowGame } from "../data/queries.ts";
import { reasonOf, short } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Hint, useHint } from "../ui/hint.tsx";
import { usePage } from "../ui/page.ts";
import { useVaultHere } from "../vault/vault-context.tsx";
import { attackIn, type Kind, outcomeOf, xlm } from "./story.ts";

const WAYS: { kind: Kind; title: string; says: string; go: string }[] = [
  {
    kind: "bill",
    title: "Send a false bill",
    says: `${THEFT.payee} is owed ${xlm(THEFT.bill)}. Whoever gets your copy will believe it instead.`,
    go: "Send the bill",
  },
  {
    kind: "key",
    title: "Use a stolen key",
    says: "You have Esi's. Ask for a refund as Esi, sign it, and then try to sign as Ama too.",
    go: "Use Esi's key",
  },
  {
    kind: "zero",
    title: "Hide a zero in a call",
    says: `Everyone agrees to move ${xlm(THEFT.told)} into the pool. The number you tell them to type means ${xlm(THEFT.taken)}.`,
    go: "Tell all three",
  },
];

/** What to try next, and what was tried before. */
export function Choose({ game }: { game: GameView }) {
  const { vault, people } = useVaultHere();
  const tried = game.attacks.filter(({ failed }) => failed === null).map((one) => one.kind);
  /** Starts with something that wasn't tried yet. */
  const [kind, setKind] = useState<Kind>(
    () => WAYS.find((way) => !tried.includes(way.kind))?.kind ?? "bill",
  );
  const [to, setTo] = useState<readonly number[]>([1]);
  const [hint, setHint] = useHint();
  const showGame = useShowGame();
  const heading = usePage("Rob a multisig", "choose");
  const attacking = useMutation({
    mutationFn: (request: AttackRequest) => api.attack(game.id, request),
    onSuccess: showGame,
    onError: (error) => setHint(reasonOf(error)),
  });
  const failed = game.attacks.at(-1)?.failed;
  const before = game.attacks.flatMap((attack) => {
    const question = vault.questions.find(({ id }) => id === attack.question);
    return question ? [{ attack, question }] : [];
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (kind === "bill" && to.length === 0) return setHint("Pick at least one signer to fool.");
    setHint(null);
    attacking.mutate(kind === "bill" ? { kind, to: [...to] } : { kind });
  };

  return (
    <form className="words" onSubmit={submit} noValidate>
      <h1 ref={heading} tabIndex={-1}>
        {before.length === 0 ? "The multisig is ready. Rob it" : "What will you try next?"}
      </h1>
      {failed && <p className="note bad">{failed}</p>}
      <fieldset>
        <legend className="hidden">How to attack</legend>
        {WAYS.map((way) => (
          <Fragment key={way.kind}>
            <label className="pick plain">
              <span>
                <b>{way.title}</b>
                <span className="soft">{way.says}</span>
              </span>
              <input
                type="radio"
                name="attack"
                checked={kind === way.kind}
                onChange={() => {
                  setKind(way.kind);
                  setHint(null);
                }}
              />
            </label>
            {way.kind === "bill" && kind === "bill" && (
              <div className="bill">
                <div className="invoice" aria-label="Your false bill">
                  <p>
                    <b>{THEFT.payee}</b>
                    <span>We have a new account</span>
                  </p>
                  <p>
                    <b>Please pay {xlm(THEFT.falseBill)}</b>
                    <span>to {short(game.thief!)}</span>
                  </p>
                </div>
                <fieldset className="fooling">
                  <legend>Who gets it?</legend>
                  {people.map(({ index, name }) => (
                    <label key={index}>
                      <input
                        type="checkbox"
                        checked={to.includes(index)}
                        onChange={({ target }) => {
                          setTo((now) =>
                            target.checked ? [...now, index] : now.filter((one) => one !== index),
                          );
                          setHint(null);
                        }}
                      />
                      {name}
                    </label>
                  ))}
                </fieldset>
              </div>
            )}
          </Fragment>
        ))}
      </fieldset>
      <Button type="submit" className="btn" busy={attacking.isPending}>
        {WAYS.find((way) => way.kind === kind)!.go}
      </Button>
      <Hint>{hint}</Hint>
      {before.length > 0 && (
        <div className="whole-width">
          <h2>So far</h2>
          <ul className="log">
            {before.map(({ attack, question }) => (
              <li key={question.id}>
                <span>
                  {attackIn(attack, people)}.{" "}
                  <span className="soft">
                    {outcomeOf(attack, question, people, game.thief!).title}
                  </span>
                </span>
                <Link href={`/v/${vault.id}/q/${question.id}`}>
                  Open<span className="hidden"> {question.label} in the app</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
