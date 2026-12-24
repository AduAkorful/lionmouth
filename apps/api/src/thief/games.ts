import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import {
  type Action,
  actionKey,
  type AttackRequest,
  type AttackView,
  type GameView,
  type QuestionView,
  THEFT,
  viewAction,
  writeJoin,
} from "@lionmouth/shared";

import { NoGame, Refused, Unavailable } from "../errors.ts";
import { log } from "../log.ts";
import type { Setups } from "../setups/setups.ts";
import { Crew, type Stage } from "./crew.ts";
import { type Cast, fillPool, newCast, payFromPool, termsOf } from "./scene.ts";

/** Making a vault is mostly waiting, but each one takes a fee account for a moment. */
const AT_ONCE = 2;
/** The most visitors that can wait for a vault at the same time. */
const LONGEST_QUEUE = 12;
/** Whoever hasn't asked about their game for this long isn't waiting any more. */
const GONE = 60;
/** A game can be played for this long. After that we forget its keys. */
const LIFE = 3 * 3_600;
/** A vault that nobody took for this long makes way for a new one. Stellar forgets unused ones. */
const STALE = 2 * 86_400;
/** After something went wrong, wait this long before making another vault. */
const RECOVERY = 30;
/** How long filling the pool may take after its answers open. */
const PATIENCE = 180;
/** How long it takes a signer to notice that something is wrong, and stop it. */
const REACTION = 12;
/** From this long after the opening time, a signer can give up on what can't be done. */
const HEAD_START = 600;

/** Everyone's place in the vault's list. */
const [AMA, KOFI, ESI] = [0, 1, 2];
const FIRST_BILL = 1042;

interface Attack extends Omit<AttackView, "fooled" | "over"> {
  /** By their place in the list. */
  fooled: number[];
  /** What the thief wants the vault to do. */
  wants: Action;
  /** A signer is stopping it right now. */
  stopping: boolean;
}

interface Game {
  id: string;
  /** Null while the visitor waits for a vault. */
  crew: Crew | null;
  attacks: Attack[];
  startedAt: number;
  seenAt: number;
}

/** A vault that is being made, and how many of the steps are done. */
interface Making {
  step: number;
}

/**
 * The thief demo. Each visitor gets a vault of their own to rob, and we play its signers: whoever is
 * lied to believes it, and the others answer what they know.
 *
 * Nothing about these vaults is special. They are set up, asked, answered and opened like any other,
 * so whatever happens in them is what the contract does. All of it is forgotten when the backend stops,
 * and then only the vaults are left.
 */
export class Games {
  readonly #setups: Setups;
  readonly #stage: Stage;
  readonly #wanted: number;
  readonly #games = new Map<string, Game>();
  /** Longest ready first. */
  readonly #ready: { crew: Crew; since: number }[] = [];
  readonly #making = new Set<Making>();
  /** Everything we are still doing for someone. */
  readonly #busy = new Set<Promise<void>>();
  #restingUntil = 0;

  /** `wanted` is how many vaults to keep ready. With none, there is no demo. */
  constructor(setups: Setups, stage: Stage, wanted: number) {
    this.#setups = setups;
    this.#stage = stage;
    this.#wanted = wanted;
  }

  start(): GameView {
    if (this.#wanted === 0) {
      throw new Refused("NoDemo", "This server doesn't offer the thief demo.");
    }
    if (this.#ready.length === 0 && this.#waiting().length >= LONGEST_QUEUE) {
      throw new Unavailable(
        "Too many thieves are waiting for a multisig. Try again in a few minutes.",
      );
    }
    const now = this.#stage.now();
    const id = randomBytes(16).toString("hex");
    this.#games.set(id, { id, crew: null, attacks: [], startedAt: now, seenAt: now });
    this.#handOut();
    return this.view(id);
  }

  view(id: string): GameView {
    const game = this.#games.get(id);
    if (!game) throw new NoGame();
    game.seenAt = this.#stage.now();
    const { crew, attacks } = game;
    return {
      id,
      step: crew ? THEFT.steps : this.#stepOf(game),
      vault: crew?.vault ?? null,
      thief: crew?.cast.thief ?? null,
      attacks: attacks.map((attack) => ({
        kind: attack.kind,
        fooled: attack.fooled.map((place) => crew!.cast.signers[place]!.key.publicKey()),
        question: attack.question,
        refused: attack.refused,
        failed: attack.failed,
        over: this.#isOver(crew!, attack),
      })),
      ended: this.#endOf(game),
    };
  }

  attack(id: string, request: AttackRequest): GameView {
    const game = this.#games.get(id);
    if (!game) throw new NoGame();
    const { crew, attacks } = game;
    if (!crew) throw new Refused("NotReady", "Your multisig isn't ready yet.");
    if (this.#endOf(game)) {
      throw new Refused("GameOver", "This multisig has been through enough. Start with a new one.");
    }
    const last = attacks.at(-1);
    if (last && !this.#isOver(crew, last)) {
      throw new Refused("OneAtATime", "See how your last attack ends first.");
    }
    const { vault, cast } = crew;
    const everyone = [AMA, KOFI, ESI];
    const attack: Attack = {
      kind: request.kind,
      fooled: request.kind === "bill" ? request.to : request.kind === "key" ? [ESI] : everyone,
      wants:
        request.kind === "zero"
          ? fillPool(vault, THEFT.taken, THEFT.told)
          : payFromPool(vault, THEFT.falseBill, cast.thief),
      question: null,
      refused: null,
      failed: null,
      stopping: false,
    };
    attacks.push(attack);
    this.#do(this.#play(crew, attack, attacks.length));
    return this.view(id);
  }

  /** Keeps vaults ready, and plays whatever the signers would do by now. */
  tick(): void {
    const now = this.#stage.now();
    for (const [id, { crew, startedAt, seenAt }] of this.#games) {
      if (now > startedAt + LIFE || (!crew && now > seenAt + GONE)) this.#games.delete(id);
    }
    while (this.#ready[0] && now > this.#ready[0].since + STALE) this.#ready.shift();
    this.#handOut();
    const wanted = this.#wanted === 0 ? 0 : this.#wanted + this.#waiting().length;
    while (
      now >= this.#restingUntil &&
      this.#making.size < AT_ONCE &&
      this.#ready.length + this.#making.size < wanted
    ) {
      this.#do(this.#keepReady());
    }
    for (const { crew, attacks } of this.#games.values()) {
      if (crew) for (const attack of attacks) this.#watch(crew, attack);
    }
  }

  /** Waits for everything that was started. */
  async finish(): Promise<void> {
    await Promise.all(this.#busy);
  }

  /** `work` must take care of its own failures. */
  #do(work: Promise<void>): void {
    const done = work.finally(() => this.#busy.delete(done));
    this.#busy.add(done);
  }

  /** Whoever still waits for a vault, longest first. */
  #waiting(): Game[] {
    return [...this.#games.values()].filter(({ crew }) => crew === null);
  }

  #handOut(): void {
    for (const game of this.#waiting()) {
      const ready = this.#ready.shift();
      if (!ready) return;
      game.crew = ready.crew;
    }
  }

  /** The first in line gets the vault that is furthest along. */
  #stepOf(game: Game): number {
    const steps = [...this.#making].map(({ step }) => step).sort((a, b) => b - a);
    return steps[this.#waiting().indexOf(game)] ?? 0;
  }

  async #keepReady(): Promise<void> {
    const making: Making = { step: 0 };
    this.#making.add(making);
    try {
      const crew = await this.#make(making);
      this.#ready.push({ crew, since: this.#stage.now() });
    } catch (error) {
      log("A vault for the thief demo didn't work out", error);
      this.#restingUntil = this.#stage.now() + RECOVERY;
    } finally {
      this.#making.delete(making);
    }
  }

  /** A vault that holds money and has more in its pool, put there by its signers. */
  async #make(making: Making): Promise<Crew> {
    const { wallets, reader, now, pause } = this.#stage;
    const cast = newCast();
    const money = THEFT.inPool + THEFT.inVault;
    // Ama brings the money, and everyone has a little to keep their account open.
    const balances = cast.signers.map(
      ({ key }, place) =>
        [key.publicKey(), 2n * THEFT.opening + (place === AMA ? money : 0n)] as const,
    );
    await wallets.openAccounts(
      new Map([...balances, [cast.acme, THEFT.opening], [cast.thief, THEFT.opening]]),
    );
    making.step = 1;

    const vault = await this.#setUp(cast);
    const crew = new Crew(vault, cast, await reader.terms(vault), this.#stage);
    making.step = 2;
    await crew.deposit(AMA, money);
    making.step = 3;

    const question = await crew.ask(KOFI, "October savings");
    const fill = fillPool(vault, THEFT.inPool, THEFT.inPool);
    await Promise.all([AMA, KOFI, ESI].map((by) => crew.seal(by, question, fill)));
    making.step = 4;
    while (this.#questionOf(crew, question.id)?.status !== "done") {
      if (now() > Number(question.opens_at) + PATIENCE) {
        throw new Unavailable(`The pool of demo vault ${vault} wasn't filled in time.`);
      }
      await sleep(pause);
    }
    log(`Demo vault ${vault} is ready`);
    return crew;
  }

  async #setUp(cast: Cast): Promise<string> {
    const terms = termsOf(cast);
    const { setup, ownerCode } = this.#setups.propose(terms);
    for (const [seat, { key }] of cast.signers.entries()) {
      const signed = key.signMessage(writeJoin(setup.id, terms, seat, null));
      this.#setups.join(setup.id, {
        seat,
        wallet: key.publicKey(),
        signature: Buffer.from(signed).toString("hex"),
        quantumSafe: null,
      });
    }
    return (await this.#setups.create(setup.id, ownerCode)).vault!;
  }

  /** Asks, and has everyone answer who would. `count` is the number of this attack. */
  async #play(crew: Crew, attack: Attack, count: number): Promise<void> {
    const { vault, cast } = crew;
    const { kind, fooled, wants } = attack;
    const [by, label] = {
      bill: [AMA, `Invoice ${FIRST_BILL + count}`] as const,
      key: [ESI, "Urgent refund"] as const,
      zero: [AMA, "November savings"] as const,
    }[kind];
    try {
      const question = await crew.ask(by, label);
      attack.question = question.id;
      const honest = payFromPool(vault, THEFT.bill, cast.acme);
      // With a stolen key, the others only see a request they know nothing about.
      const answering = kind === "key" ? [ESI] : [AMA, KOFI, ESI];
      const sealed = await Promise.allSettled(
        answering.map((place) =>
          crew.seal(place, question, fooled.includes(place) ? wants : honest),
        ),
      );
      for (const one of sealed) {
        // The vault goes on without it, as it does when a real signer is too late.
        if (one.status === "rejected") log(`An answer in demo vault ${vault} is missing`, one);
      }
      if (kind === "key") attack.refused = await crew.forge(ESI, AMA, question, wants);
    } catch (error) {
      log(`An attack on demo vault ${vault} broke off`, error);
      if (attack.question === null) {
        attack.failed = "Stellar was too slow, so this never got to the multisig. Try it again.";
      }
    }
  }

  /** Has a signer stop what they would stop. It is tried again if that fails. */
  #watch(crew: Crew, attack: Attack): void {
    if (attack.question === null || attack.stopping) return;
    const question = this.#questionOf(crew, attack.question);
    if (!question) return;
    const now = this.#stage.now();
    const awake = [AMA, KOFI, ESI].find((place) => !attack.fooled.includes(place));
    let stopper: number | undefined;
    if (question.status === "waiting" && isWhat(question, attack.wants)) {
      const openedAt = question.waitsUntil! - THEFT.wait;
      if (now >= openedAt + REACTION) stopper = awake;
    } else if (question.status === "asked" && now > question.opensAt + HEAD_START) {
      stopper = awake ?? AMA;
    }
    if (stopper === undefined) return;
    attack.stopping = true;
    this.#do(
      crew
        .stop(stopper, question.id)
        .catch((error: unknown) => log(`Couldn't stop an attack on ${crew.vault}`, error))
        .finally(() => (attack.stopping = false)),
    );
  }

  /** Whether the thief has nothing left to wait for. Acme's own payment may still be waiting. */
  #isOver(crew: Crew, { kind, question: id, wants, failed }: Attack): boolean {
    if (id === null) return failed !== null;
    const question = this.#questionOf(crew, id);
    if (!question) return false;
    if (question.status === "waiting") return !isWhat(question, wants);
    // A call that takes too much is refused each time it is tried, until the signers give up on it.
    return question.status !== "asked" || (kind === "zero" && question.problem !== null);
  }

  #endOf({ crew, attacks }: Game): GameView["ended"] {
    if (!crew) return null;
    const won = attacks.some(({ question: id, wants }) => {
      const question = id === null ? undefined : this.#questionOf(crew, id);
      return question?.status === "done" && isWhat(question, wants);
    });
    return won ? "won" : attacks.length >= THEFT.attacks ? "worn-out" : null;
  }

  #questionOf({ vault }: Crew, id: number): QuestionView | undefined {
    return this.#stage.vaults.saved(vault).questions.find((question) => question.id === id);
  }
}

const isWhat = ({ action }: QuestionView, wants: Action): boolean =>
  action !== null && actionKey(action) === actionKey(viewAction(wants));
