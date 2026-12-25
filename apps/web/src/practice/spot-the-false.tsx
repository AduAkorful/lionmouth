import { Fragment, useEffect, useRef, useState } from "react";

import { practice } from "../data/keep.ts";
import { colourOf, FAINT, rgb } from "../data/people.ts";
import { BLANK, woven } from "../rings/shapes.ts";
import type { Part } from "../rings/stage.ts";
import { Headline } from "../ui/money.tsx";
import { Ring } from "../ui/ring.tsx";
import { billAt, type Claim, isFalse, type PracticeBill } from "./bills.ts";

/** How many right answers close a ring. Three for each of its three colours. */
const ROUND = 9;

interface Game {
  id: string;
  turn: number;
  streak: number;
  /** What the player said about this bill, or null while they look at it. */
  said: "real" | "false" | null;
}

const newGame = (): Game => ({ id: String(Math.random()), turn: 0, streak: 0, said: null });

/** Something to do for whoever has nothing to sign: tell false bills from real ones. */
export function SpotTheFalse() {
  const [game, setGame] = useState(newGame);
  const [best, setBest] = useState(practice.best);
  const { id, turn, streak, said } = game;
  // A right answer already counts while it is on show, but the bill has to stay the same.
  const [bill, setBill] = useState(() => billAt(id, turn, streak));
  const isRight = said !== null && (said === "false") === isFalse(bill);
  const isOver = said !== null && !isRight;
  const paper = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    // The buttons that were pressed are gone, so the keyboard needs a new place.
    if (moved.current) (said ? next : paper).current?.focus();
  }, [said, turn, id]);

  const say = (what: "real" | "false") => {
    const right = (what === "false") === isFalse(bill);
    const reached = right ? streak + 1 : streak;
    moved.current = true;
    setGame({ ...game, said: what, streak: reached });
    if (reached > best) {
      setBest(reached);
      practice.keep(reached);
    }
  };
  const goOn = () => {
    const then = isOver ? newGame() : { ...game, turn: turn + 1, said: null };
    setGame(then);
    setBill(billAt(then.id, then.turn, then.streak));
  };

  const why = whyOf(bill);
  return (
    <section className="spot">
      <div className="title">
        <h2>Spot the false bill</h2>
        <p className="soft">About half are false. It's only practice.</p>
      </div>
      <div className="score">
        <Ring parts={progress(id, streak, said !== null, isOver)}>
          <Headline
            of={{
              large: String(streak),
              small: ["in a row", ...(best > 0 ? [`best ${best}`] : [])],
            }}
          />
        </Ring>
      </div>
      <div className="desk">
        <div className="invoice" ref={paper} tabIndex={-1} role="group" aria-label="The bill">
          <p>
            <b>{bill.payee}</b>
            <span>Bill</span>
          </p>
          <Claimed claim={bill.says} right={said ? bill.known : null} />
        </div>
        <div className="notes" role="group" aria-label="Your notes">
          <p>
            <b>{bill.payee}</b>
            <span>Your notes</span>
          </p>
          <Claimed claim={bill.known} right={null} />
        </div>
        <div className="row">
          {said === null ? (
            <>
              <button type="button" className="btn" onClick={() => say("real")}>
                Pay it
              </button>
              <button type="button" className="btn line" onClick={() => say("false")}>
                It's false
              </button>
            </>
          ) : (
            <button type="button" className="btn" ref={next} onClick={goOn}>
              {isOver ? "Start again" : "Next bill"}
            </button>
          )}
        </div>
        <p className={isOver ? "verdict bad" : "verdict"} role="status">
          {said !== null && (
            <>
              <b>{isRight ? "Right." : why ? "You paid a thief." : "That one was real."}</b>{" "}
              {why ?? "Everything matches."}
            </>
          )}
        </p>
      </div>
    </section>
  );
}

/** An amount and an account. Next to the right ones, whatever differs stands out. */
function Claimed({ claim: { amount, account }, right }: { claim: Claim; right: Claim | null }) {
  const money = `${amount.toLocaleString("en-US")} USDC`;
  return (
    <>
      <p>{right && right.amount !== amount ? <mark>{money}</mark> : money}</p>
      <p className="mono address-text">
        {account.match(/.{1,4}/g)!.map((group, i) => (
          <Fragment key={i}>
            <span>
              {[...group].map((letter, j) =>
                right && right.account[i * 4 + j] !== letter ? (
                  <mark key={j}>{letter}</mark>
                ) : (
                  letter
                ),
              )}
            </span>
            <wbr />
          </Fragment>
        ))}
      </p>
    </>
  );
}

/** What gives a false bill away, or null for a real one. */
function whyOf(bill: PracticeBill): string | null {
  if (!isFalse(bill)) return null;
  return bill.says.amount === bill.known.amount
    ? "The account isn't theirs."
    : "The amount is wrong.";
}

/** A ring that gets one part longer with every right answer. The next one has another pattern. */
function progress(game: string, streak: number, answered: boolean, isOver: boolean): Part[] {
  // The ninth part stays on show until the next bill.
  const closed = answered && !isOver && streak % ROUND === 0;
  const filled = closed ? ROUND : streak % ROUND;
  const round = Math.floor(streak / ROUND) - (closed ? 1 : 0);
  const half = Math.PI / ROUND;
  return Array.from({ length: ROUND }, (_, i) => {
    const taken = i < filled;
    return {
      id: `practice.${game}.${i}`,
      shape: taken ? woven(`Practice|${round}`) : BLANK,
      colour: rgb(taken && !isOver ? colourOf(Math.floor(i / 3)) : FAINT),
      alpha: taken ? (isOver ? 0.4 : 0.74) : 0.6,
      sparse: !taken,
      joined: closed,
      // As in every ring of three, the first colour is around the top.
      arc: { at: -Math.PI / 2 - Math.PI / 3 + half * (2 * i + 1), half },
      change: { ms: 900, wring: isOver ? 0.6 : -0.8 },
    };
  });
}
