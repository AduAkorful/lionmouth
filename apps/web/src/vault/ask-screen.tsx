import { DRILL, isName, NAME_RULE, type QuestionView, type VaultView } from "@lionmouth/shared";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";

import { useAccount } from "../account/account-context.tsx";
import { api } from "../data/api.ts";
import { findAsked, writeAsk } from "../data/stellar.ts";
import { toHex } from "../data/hex.ts";
import { answerKey, draft } from "../data/keep.ts";
import { arcOf, type Person, rgb } from "../data/people.ts";
import { useShowVault } from "../data/queries.ts";
import { dateOf, now, whenOf } from "../data/time.ts";
import { reasonOf, sentence } from "../data/words.ts";
import { BLANK } from "../rings/shapes.ts";
import type { Part } from "../rings/stage.ts";
import { Button } from "../ui/button.tsx";
import { Hint, useHint } from "../ui/hint.tsx";
import { Listed } from "../ui/listed.tsx";
import { sized } from "../ui/money.tsx";
import { usePage } from "../ui/page.ts";
import { Names, Ring, Seats } from "../ui/ring.tsx";
import { Unbroken } from "../ui/unbroken.tsx";
import { madeKey } from "../wallet/index.ts";
import type { Changing } from "./change-answer.tsx";
import { hasEmptyLists, isAboutChange, isLate, leakIn } from "./tally.ts";
import { useVaultHere } from "./vault-context.tsx";
import { changedAt } from "./words.ts";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** The vault wants at least a minute, and a wallet needs time to be read. */
const SOONEST = 2 * MINUTE;
const LATEST = 14 * DAY;

/** What to call a request, and what to leave out of its name, depends on what it can be about. */
const ABOUT = {
  pay: {
    title: "What needs paying?",
    example: "Invoice 7",
    how: "Name it in the middle of the ring, the way it's written on the invoice. Leave out who and how much: everyone finds that on their own copy.",
    twice: "Asking twice could pay it twice.",
  },
  any: {
    title: "What needs doing?",
    example: "Lower the fee",
    how: "Name it in the middle of the ring, so everyone knows what it is about. Leave out the details, such as who, how much, or which contract and values: everyone finds those for themselves.",
    twice: "Asking twice could do it twice.",
  },
  change: {
    title: "What should change?",
    example: "Add Acme",
    how: "Name it in the middle of the ring, with the name that everyone should write. Leave out the address: every signer gets it from its owner, and not from you.",
    twice: "One of them is enough.",
  },
  key: {
    title: "Add your quantum-safe key",
    example: "Quantum-safe key",
    how: "The other signers fill in its code themselves, so give it to each of them yourself. Your own answer is filled in for you.",
    twice: "One of them is enough.",
  },
  drill: {
    title: "Start a fire drill",
    example: DRILL,
    how: "Everyone gets a practice bill of their own, some of them false, and signs whether it is real. Then you all see who answered, how fast, and who got it right. No money moves.",
    twice: "One at a time is enough.",
  },
} as const;

type Choice = "soon" | "hour" | "tomorrow" | "other";

/** What has been filled in so far. */
interface Asking {
  label: string;
  choice: Choice;
  other: string;
}

/** The vault takes this many letters, and the field stops there. */
const LONGEST_NAME = 32;

/** Noon tomorrow, in the clock of whoever is asking. */
function tomorrow(): number {
  const day = new Date();
  day.setDate(day.getDate() + 1);
  return Math.floor(day.setHours(12, 0, 0, 0) / 1000);
}

/** A time as the browser's own date field writes it. */
function forField(at: number): string {
  const local = new Date((at - new Date(at * 1000).getTimezoneOffset() * 60) * 1000);
  return local.toISOString().slice(0, 16);
}

/** The question that came of something sent from here. */
const findIn = (
  questions: readonly QuestionView[],
  sent: readonly { name: string; at: number }[],
  signer: string | null | undefined,
) =>
  questions.find(
    ({ label, opensAt, askedBy }) =>
      askedBy === signer && sent.some(({ name, at }) => name === label && at === opensAt),
  );

const isDrillName = (name: string) => name.toLowerCase() === DRILL.toLowerCase();

/**
 * Fills in someone's own answer to their request for a key. The key is the one that their wallet made
 * on this page, and never something a link could bring along.
 */
function startKeyAnswer(vault: string, question: number, { name, wallet }: Person): void {
  const key = madeKey(wallet!);
  const answer = answerKey(vault, question, wallet!);
  draft.write(`${answer}.kind`, "change");
  draft.write(`${answer}.change`, {
    kind: "new-key",
    leaves: name,
    quantumSafe: key && toHex(key.fingerprint),
  } satisfies Partial<Changing>);
}

/** Why a request can't be called this. */
const flawInName = (name: string, vault: VaultView): string | null =>
  isDrillName(name.trim())
    ? `That name is kept for fire drills. ${
        vault.payees.length > 0
          ? "You can start one from Signers."
          : "They need a payee, and this multisig has none."
      }`
    : leakIn(name, vault);

/** What a signer's own request for their key is called. */
export function keyName(name: string): string {
  const label = `${ABOUT.key.example} for ${name}`;
  return label.length <= LONGEST_NAME ? label : ABOUT.key.example;
}

/** Where a signer names something the vault should do. What exactly is for everyone to find. */
export function AskScreen() {
  const { vault, people, me } = useVaultHere();
  const { signTransaction } = useAccount();
  const showVault = useShowVault();
  const [, go] = useLocation();
  const search = new URLSearchParams(useSearch());
  const again = search.get("label");
  /**
   * Whoever comes from a list or the signers wants to change them, and not to pay anyone. With empty
   * lists there is nothing else to ask for.
   */
  const changes =
    ["change", "key"].includes(search.get("about") ?? "") ||
    isAboutChange(again ?? "") ||
    hasEmptyLists(vault);
  /** A signer wants the others to add the key that their own wallet makes. */
  const addsKey =
    me !== null && !me.hasKey && (search.get("about") === "key" || again === keyName(me.name));
  /** The bills are made out by the payees, so there have to be some. */
  const drilling =
    vault.payees.length > 0 && (search.get("about") === "drill" || isDrillName(again ?? ""));
  const key = `ask.${vault.id}.${me?.wallet ?? ""}`;
  const [kept] = useState(() => draft.read<Partial<Asking>>(key, {}));
  const [label, setLabel] = useState(
    drilling
      ? DRILL
      : addsKey
        ? keyName(me.name)
        : (again ?? (kept.label && changes === isAboutChange(kept.label) ? kept.label : "")),
  );
  const [choice, setChoice] = useState<Choice>(kept.choice ?? "tomorrow");
  const [other, setOther] = useState(() => kept.other ?? forField(tomorrow() + DAY));
  const [hint, setHint] = useHint();
  /** The hint is about the name, and not about anything else on the page. */
  const [aboutName, setAboutName] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  /** Asked for, but the page hasn't heard of it yet. */
  const [onItsWay, setOnItsWay] = useState<string | null>(null);
  /** Everything that was sent from here, in case the reply gets lost and nobody knows if it arrived. */
  const sent = useRef<{ name: string; at: number }[]>([]);
  const field = useRef<HTMLInputElement>(null);
  /** What to call it depends on what this vault can do. */
  const about = drilling
    ? "drill"
    : addsKey
      ? "key"
      : changes
        ? "change"
        : vault.contracts.length === 0
          ? "pay"
          : "any";
  const { title, example, how, twice } = ABOUT[about];
  const heading = usePage("Ask the signers", onItsWay);
  const name = label.trim().replace(/\s+/g, " ");
  const twin = vault.questions.find(
    (question) =>
      question.label.toLowerCase() === name.toLowerCase() &&
      ["asked", "waiting", "done"].includes(question.status),
  );
  /** Nothing came of these yet, so someone may be about to ask for the same thing in other words. */
  const undecided = vault.questions.filter(
    (question) => question !== twin && isLate(question, now()),
  );

  useEffect(() => {
    if (!drilling && !addsKey) draft.write(key, { label, choice, other });
  }, [drilling, addsKey, key, label, choice, other]);
  // Whether the reply came or not, a question that shows up in the vault has been asked.
  useEffect(() => {
    const asked = findIn(vault.questions, sent.current, me?.wallet);
    if (!asked) return;
    if (addsKey) startKeyAnswer(vault.id, asked.id, me);
    else draft.write(key, null);
    go(`/q/${asked.id}`, { replace: true });
  }, [vault, me, addsKey, key, go]);

  const opensAt = () =>
    ({
      soon: now() + 3 * MINUTE,
      hour: now() + HOUR,
      tomorrow: tomorrow(),
      other: Math.floor(new Date(other).getTime() / 1000),
    })[choice];
  const parts = people.map((person): Part => ({
    id: `${vault.id}.ask.${person.index}`,
    shape: BLANK,
    colour: rgb(person.colour),
    alpha: person.isMe ? 1 : 0.7,
    sparse: true,
    arc: arcOf(person.index, people),
  }));
  const say = (text: string | null, isAboutName = false) => {
    setHint(text);
    setAboutName(isAboutName);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!me?.wallet || busy) return;
    const at = opensAt();
    const problem = !name
      ? "Give it a name first."
      : !isName(name)
        ? `"${name}" can't be used. ${NAME_RULE}`
        : twin && twin.status !== "done"
          ? "Stop the one that is still open first."
          : drilling
            ? null
            : flawInName(name, vault);
    if (problem) {
      say(problem, true);
      field.current?.focus();
      return;
    }
    if (!(at >= now() + SOONEST && at <= now() + LATEST)) {
      say("Pick a time between two minutes and 14 days from now.");
      return;
    }
    say(null);
    try {
      setBusy("Writing the question.");
      const written = await writeAsk(vault.id, me.wallet, name, at);
      // An earlier try can't slip in after this look, because Stellar takes a wallet's transactions
      // in order and this one has the same number.
      const earlier = sent.current.filter((question) => question.name === name);
      const there =
        earlier.length > 0 &&
        (await findAsked(
          vault.id,
          me.wallet,
          name,
          earlier.map(({ at }) => at),
        ));
      let after = there ? await api.vault(vault.id) : null;
      if (!after) {
        setBusy("Waiting for your wallet.");
        const transaction = await signTransaction(
          written,
          `Ask the signers of ${vault.name} about "${name}". Their answers open ${whenOf(at)}.`,
        );
        setBusy("Asking the signers.");
        sent.current.push({ name, at });
        after = (await api.send(vault.id, { transaction })).vault;
      }
      showVault(after);
      if (!addsKey) draft.write(key, null);
      if (!findIn(after.questions, sent.current, me.wallet)) setOnItsWay(name);
    } catch (error) {
      say(reasonOf(error));
    } finally {
      setBusy(null);
    }
  };

  if (onItsWay) {
    return (
      <main className="page">
        <h1 ref={heading} tabIndex={-1}>
          You asked for {onItsWay}
        </h1>
        <p className="soft wide">
          It is on Stellar, and this page shows it in a moment. There is no need to ask again.
        </p>
        <div className="row">
          <Link href="/" className="link">
            Back to requests
          </Link>
        </div>
      </main>
    );
  }
  const options: [Choice, string][] = [
    ["soon", "In 3 minutes"],
    ["hour", "In an hour"],
    ["tomorrow", sentence(whenOf(tomorrow()))],
    ["other", "Another time"],
  ];
  return (
    <main>
      <form className="one-request form" onSubmit={(event) => void submit(event)} noValidate>
        <div className="title">
          <h1 ref={heading} tabIndex={-1}>
            <Unbroken>{title}</Unbroken>
          </h1>
          <p>{how}</p>
        </div>
        <div className="scene">
          <Ring
            field
            parts={parts}
            count={people.length}
            seats={
              <Seats people={people} standing={() => "absent"} words={() => "Will be asked"} />
            }
          >
            <input
              ref={field}
              readOnly={drilling}
              className="num text"
              style={sized(Math.max(9, label.length || example.length))}
              maxLength={LONGEST_NAME}
              autoComplete="off"
              aria-label={title}
              aria-invalid={hint !== null && aboutName}
              aria-describedby="ask-hint"
              placeholder={example}
              value={label}
              onChange={(event) => {
                const { value } = event.target;
                setLabel(value);
                const problem =
                  value.length === LONGEST_NAME
                    ? `A name can have ${LONGEST_NAME} letters at most.`
                    : flawInName(value, vault);
                // Not again with every letter.
                if (problem !== (hint?.text ?? null)) say(problem, true);
              }}
            />
          </Ring>
        </div>
        <div className="words">
          <Names people={people} />
          <fieldset disabled={busy !== null}>
            <legend>When do the answers open?</legend>
            {options.map(([value, words]) => (
              <label className="pick" key={value}>
                <input
                  type="radio"
                  name="opens"
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                />
                <b>{words}</b>
                {value === "soon" && <span className="soft small">if everyone is here</span>}
              </label>
            ))}
          </fieldset>
          {choice === "other" && (
            <label className="field">
              <span>Date and time</span>
              <input
                className="box"
                type="datetime-local"
                value={other}
                min={forField(now() + SOONEST)}
                max={forField(now() + LATEST)}
                onChange={(event) => setOther(event.target.value)}
              />
            </label>
          )}
          {twin && (
            <p className={twin.status === "done" ? "note" : "note bad"}>
              <span>
                {twin.status === "done"
                  ? `"${twin.label}" was ${twin.action?.kind === "pay" ? "paid" : "done"} already, on ${dateOf(changedAt(twin))}. Ask again only if this is another one.`
                  : `"${twin.label}" is still open. ${twice}`}
              </span>
              <Link href={`/q/${twin.id}`} className="link">
                Look at it
              </Link>
            </p>
          )}
          {undecided.length > 0 && !drilling && (
            <p className="note">
              <span>
                <Listed
                  of={undecided.map(({ id, label }) => (
                    <Link key={id} href={`/q/${id}`} className="link">
                      {label}
                    </Link>
                  ))}
                />{" "}
                {undecided.length === 1 ? "hasn't" : "haven't"} been decided yet, and can still go
                ahead. If this is for the same thing, stop that one first.
              </span>
            </p>
          )}
          {me ? (
            <p className="says">
              Lionmouth only reminds signers who turned that on, so tell the others once you have
              asked.
            </p>
          ) : (
            <p className="hint">Only a signer of this multisig can ask the others.</p>
          )}
          <div className="row">
            <Button type="submit" className="btn" busy={busy !== null} disabled={!me}>
              {drilling ? "Start the drill" : "Ask the signers"}
            </Button>
            <Link href="/" className="link">
              Not now
            </Link>
          </div>
          <Hint id="ask-hint" busy={busy}>
            {hint}
          </Hint>
        </div>
      </form>
    </main>
  );
}
