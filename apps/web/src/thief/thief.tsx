import { type GameView, THEFT } from "@lionmouth/shared";
import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";

import { api, ApiError } from "../data/api.ts";
import { peopleOf } from "../data/people.ts";
import { queries, useGame, useShowGame } from "../data/queries.ts";
import { reasonOf } from "../data/words.ts";
import { FrontBar } from "../landing/front-bar.tsx";
import { useAlive } from "../ui/alive.ts";
import { Button } from "../ui/button.tsx";
import { Hint } from "../ui/hint.tsx";
import { Needed } from "../ui/needed.tsx";
import { usePage } from "../ui/page.ts";
import { Ring, Seats } from "../ui/ring.tsx";
import { vaultParts } from "../vault/question-parts.ts";
import { Robbery } from "./robbery.tsx";
import { xlm } from "./story.ts";

/** A page where anyone can attack a real vault, without a wallet. */
export function Thief() {
  const { game } = useParams<{ game?: string }>();
  return (
    <QueryClientProvider client={queries}>
      <div className="inside">
        <FrontBar />
        {game ? <Game key={game} id={game} /> : <Start />}
      </div>
    </QueryClientProvider>
  );
}

function useStart() {
  const [, go] = useLocation();
  const showGame = useShowGame();
  return useMutation({
    mutationFn: api.startGame,
    onSuccess: (game) => {
      showGame(game);
      go(`/thief/${game.id}`);
    },
  });
}

function Game({ id }: { id: string }) {
  const { data: game, error } = useGame(id);
  const start = useStart();
  if (!game) {
    if (!error) return <p className="loading">Loading</p>;
    const isOver = error instanceof ApiError && error.code === "NoGame";
    return <Start problem={isOver ? null : reasonOf(error)} isOver={isOver} />;
  }
  if (!game.vault || !game.thief) return <Preparing game={game} />;
  return (
    <Robbery
      game={{ ...game, vault: game.vault, thief: game.thief }}
      onNew={() => start.mutate()}
    />
  );
}

/** The signers before their vault exists. */
const crew = (ready: boolean) =>
  peopleOf(
    THEFT.signers.map((name) => ({ name, wallet: ready ? name : null })),
    null,
  );

function Start({ problem = null, isOver = false }: { problem?: string | null; isOver?: boolean }) {
  const heading = usePage("Rob a multisig", "start");
  const alive = useAlive();
  const start = useStart();
  const people = crew(true);
  return (
    <main className="thief">
      <section className="one-request">
        <div className="words">
          <h1 ref={heading} tabIndex={-1}>
            {isOver ? "That multisig is gone. Rob another" : "Try to rob a multisig"}
          </h1>
          <p>
            You are the thief. You get a real multisig on testnet, with {xlm(THEFT.inVault)} in it
            and {xlm(THEFT.inPool)} more in a lending pool. Ama, Kofi and Esi sign for it, and two
            of them have to write the same thing before anything happens.
          </p>
          <p>You win when the money reaches your wallet. It can be done.</p>
          <Button
            className="btn"
            busy={start.isPending}
            waiting={!alive}
            onClick={() => start.mutate()}
          >
            Get a multisig to rob
          </Button>
          <Hint>{start.error ? reasonOf(start.error) : problem}</Hint>
          <dl className="real">
            <div>
              <dt>What is real</dt>
              <dd className="soft">
                The multisig, every answer and every payment. It runs the same contract as any
                other, and you can look each step up on Stellar.
              </dd>
            </div>
            <div>
              <dt>What is played</dt>
              <dd className="soft">
                The three signers. Our server holds their keys and answers for them. Whoever you
                fool believes you, and the others write what they know.
              </dd>
            </div>
          </dl>
        </div>
        <div className="scene">
          <Ring
            count={people.length}
            parts={vaultParts("thief", people, true)}
            seats={<Seats people={people} standing={() => "plain"} words={() => "Signer"} />}
          >
            <Needed needed={2} of={people.length} />
          </Ring>
        </div>
      </section>
    </main>
  );
}

const STEPS = [
  "Open accounts for the signers, for Acme and for you",
  "Create the multisig",
  `Put ${xlm(THEFT.inPool + THEFT.inVault)} in it`,
  `Have all three sign to move ${xlm(THEFT.inPool)} into the pool`,
  "Open their answers and make that call",
];

/** All of it really happens on Stellar, so it takes a while if no vault was ready. */
function Preparing({ game: { step } }: { game: GameView }) {
  const heading = usePage("Rob a multisig", "preparing");
  const people = crew(step >= 2);
  return (
    <main className="thief">
      <section className="one-request">
        <div className="words">
          <h1 ref={heading} tabIndex={-1}>
            Setting up your multisig
          </h1>
          <p>None was ready, so we are making a new one on Stellar. It takes about two minutes.</p>
          <ol className="log">
            {STEPS.map((text, index) => (
              <li key={text} className={index <= step ? undefined : "soft"}>
                <span>{text}</span>
                <span>{index < step ? "Done" : index === step ? "Now" : ""}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="scene">
          <Ring
            count={people.length}
            parts={vaultParts("thief", people, step >= THEFT.steps - 1)}
            seats={
              <Seats
                people={people}
                standing={(person) => (person.wallet ? "plain" : "absent")}
                words={(person) => (person.wallet ? "Signer" : "Not here yet")}
              />
            }
          >
            <span className="cap">Your multisig</span>
          </Ring>
        </div>
      </section>
    </main>
  );
}
