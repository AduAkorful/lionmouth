import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";

import { useWallet } from "../account/use-wallet.ts";
import { api } from "../data/api.ts";
import { setups } from "../data/keep.ts";
import { peopleOf, rgb } from "../data/people.ts";
import { reasonOf } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Header } from "../ui/header.tsx";
import { PagesNav } from "../ui/pages-nav.tsx";
import { Hint, useHint } from "../ui/hint.tsx";
import { Needed } from "../ui/needed.tsx";
import { usePage } from "../ui/page.ts";
import { Ring, Seats } from "../ui/ring.tsx";
import { vaultParts } from "../vault/question-parts.ts";
import { checkStep, keepDraft, reachable, readDraft, type Step, STEPS, termsOf } from "./draft.ts";
import { MoneyStep } from "./money-step.tsx";
import { PeopleStep } from "./people-step.tsx";
import { RuleStep } from "./rule-step.tsx";
import { type Change, HINT } from "./step.tsx";
import { TermsTable } from "./terms-table.tsx";

const TITLES: Record<Step, string> = {
  people: "Who signs?",
  rule: "When does it act?",
  money: "What can it do?",
  review: "Check it before you invite anyone",
};

/** Makes the terms of a new vault. Its ring grows a part for every signer as they are named. */
export function NewVaultScreen() {
  const wallet = useWallet();
  const [, go] = useLocation();
  const asked = new URLSearchParams(useSearch()).get("step");
  const [draft, setDraft] = useState(readDraft);
  const step = reachable(asked, draft);
  const [hint, setHint] = useHint();
  const [wrong, setWrong] = useState<string | null>(null);
  const heading = usePage(TITLES[step], step);
  useEffect(() => keepDraft(draft), [draft]);
  // The browser's own Back button changes the step too, and takes the last complaint with it.
  useEffect(() => {
    setHint(null);
    setWrong(null);
  }, [step, setHint]);

  const change: Change = (next) => {
    setDraft((before) => (typeof next === "function" ? next(before) : next));
    setHint(null);
    setWrong(null);
  };
  /** Set at once, unlike the state of the request, so a double click can't make two invites. */
  const proposing = useRef(false);
  const propose = useMutation({
    mutationFn: () => api.propose(termsOf(draft)),
    onSuccess: ({ setup, ownerCode }) => {
      setups.keep({ id: setup.id, name: setup.terms.name, ownerCode });
      keepDraft(null);
      go(`/join/${setup.id}`);
    },
    onError: (error) => setHint(reasonOf(error)),
    onSettled: () => void (proposing.current = false),
  });

  const at = STEPS.indexOf(step);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const problem = checkStep(step, draft);
    if (problem) {
      setHint(problem.says);
      setWrong(problem.field);
      if (problem.field) document.getElementById(problem.field)?.focus();
      return;
    }
    const next = STEPS[at + 1];
    if (next) return go(`/new?step=${next}`);
    if (proposing.current) return;
    proposing.current = true;
    propose.mutate();
  };
  const people = peopleOf(
    draft.signers.map(({ name }, index) => ({
      name: name.trim() || `Signer ${index + 1}`,
      wallet: null,
    })),
    null,
  );

  return (
    <>
      <Header>
        <PagesNav />
      </Header>
      <main>
        <form className="one-request form tall" onSubmit={submit} noValidate>
          <div className="words">
            <div className="title">
              <p className="soft">
                New multisig, step {at + 1} of {STEPS.length}
              </p>
              <h1 ref={heading} tabIndex={-1}>
                {TITLES[step]}
              </h1>
            </div>
            {step === "people" && (
              <PeopleStep
                draft={draft}
                onChange={change}
                wrong={wrong}
                wallet={wallet?.address ?? null}
              />
            )}
            {step === "rule" && <RuleStep draft={draft} onChange={change} />}
            {step === "money" && <MoneyStep draft={draft} onChange={change} wrong={wrong} />}
            {step === "review" && (
              <>
                <p>
                  Everyone you invite sees exactly this and signs it to join. After that, the lists
                  and the signers only change if enough of you write the same change. Invite people
                  you trust: one signer alone can never make it do anything, but they can stop it.
                </p>
                <TermsTable terms={termsOf(draft)} />
              </>
            )}
            <div className="row">
              <Button type="submit" className="btn" busy={propose.isPending}>
                {step !== "review"
                  ? "Continue"
                  : propose.isPending
                    ? "Making the invite"
                    : "Make the invite link"}
              </Button>
              {at > 0 && (
                <button
                  type="button"
                  className="link"
                  onClick={() => go(`/new?step=${STEPS[at - 1]}`)}
                >
                  Back
                </button>
              )}
            </div>
            <Hint id={HINT}>{hint}</Hint>
          </div>
          <div className="scene sticky">
            <Ring
              // Each signer's colour shows from the start, though nobody has joined yet.
              parts={vaultParts("new", people, false).map((part, index) => ({
                ...part,
                colour: rgb(people[index]!.colour),
              }))}
              count={people.length}
              seats={
                <Seats people={people} standing={() => "absent"} words={() => "Gets invited"} />
              }
            >
              <Needed needed={draft.needed} of={people.length} />
            </Ring>
          </div>
        </form>
      </main>
    </>
  );
}
