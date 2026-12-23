import { NotYet } from "@lionmouth/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { unlockAnswers } from "../src/jobs/answers.ts";
import { type Later, OnTime, type Task } from "../src/jobs/on-time.ts";
import type { Sent } from "../src/stellar/sender.ts";
import { savedTerms } from "../src/vaults/store.ts";
import { startBackend } from "./backend.ts";
import { DAY, FakeStellar, OPENS_AT, VAULT } from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;
/** The questions being worked on, and how to finish each. */
let working: Map<string, (result: Sent | Later | null) => void>;
let job: OnTime;

const act = vi.fn<Task["act"]>();

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar();
  backend = startBackend(stellar);
  vi.spyOn(backend.vaults, "refresh").mockResolvedValue();
  working = new Map();
  act.mockReset().mockImplementation(
    ({ vault, id }) =>
      new Promise((resolve) => {
        working.set(`${vault}${id}`, (result) => {
          working.delete(`${vault}${id}`);
          resolve(result);
        });
      }),
  );
  job = new OnTime(backend.store, backend.vaults, stellar.clock, {
    status: "asked",
    act,
    alreadyDone: [],
    slow: "",
    longestPause: 300,
  });
});

/** Puts vaults named "a", "b" and so on in the copy, each with this many questions. */
async function save(counts: Record<string, number>, answered = true): Promise<void> {
  const now = stellar.now_;
  stellar.now_ = OPENS_AT - 600;
  const id = stellar.ask();
  if (answered) await stellar.sealAll(id, ["Ama"]);
  const terms = savedTerms(await stellar.terms());
  const [standing, state] = [await stellar.standing(VAULT, []), await stellar.question(VAULT, id)];
  for (const [vault, count] of Object.entries(counts)) {
    const questions = Array.from({ length: count }, (_, i) => ({
      ...state,
      question: { ...state.question, id: i + 1 },
    }));
    backend.store.save(vault, terms, standing, questions, stellar.now_);
  }
  stellar.now_ = now;
}

const names = () => [...working.keys()].sort();
const later: Later = { at: OPENS_AT + 100, problem: null };

describe("OnTime", () => {
  it("gives every vault a turn, however much one of them has to do", async () => {
    await save({ a: 200, b: 1, c: 1, d: 3 });
    stellar.now_ = OPENS_AT;
    job.look();
    expect(names()).toEqual(["a1", "a2", "b1", "c1", "d1", "d2"]);
    // There is no room for more until one of them is done.
    job.look();
    expect(act).toHaveBeenCalledTimes(6);
    working.get("d1")!(later);
    working.get("b1")!(later);
    await vi.waitFor(() => {
      job.look();
      expect(names()).toEqual(["a1", "a2", "c1", "d2", "d3"]);
    });
  });

  it("starts one question of every vault before a second one of any", async () => {
    await save({ a: 2, b: 2, c: 2, d: 2, e: 2 });
    stellar.now_ = OPENS_AT;
    job.look();
    expect(names()).toHaveLength(6);
    expect(names()).toEqual(expect.arrayContaining(["a1", "b1", "c1", "d1", "e1"]));
  });

  it("doesn't let slow questions of one vault hold up another, or start anything twice", async () => {
    await save({ a: 5 });
    stellar.now_ = OPENS_AT;
    job.look();
    await save({ b: 1 });
    job.look();
    job.look();
    expect(names()).toEqual(["a1", "a2", "b1"]);
    expect(act).toHaveBeenCalledTimes(3);
  });

  it("leaves questions that nobody answered for last", async () => {
    await save({ a: 2, b: 2, c: 2 }, false);
    await save({ d: 2, e: 2 });
    stellar.now_ = OPENS_AT;
    job.look();
    expect(names().slice(-4)).toEqual(["d1", "d2", "e1", "e2"]);
    expect(names()).toHaveLength(6);
  });

  it("waits for everything it started", async () => {
    await save({ a: 1 });
    stellar.now_ = OPENS_AT;
    job.look();
    const finished = vi.fn();
    const done = job.finish().then(finished);
    await Promise.resolve();
    expect(finished).not.toHaveBeenCalled();
    working.get("a1")!(later);
    await done;
  });

  it("forgets what it found if the question moved on in the meantime", async () => {
    await save({ a: 1 });
    const view = () => backend.store.view("a", stellar.now_)!.questions[0]!;
    stellar.now_ = OPENS_AT;
    job.look();
    await stellar.open(VAULT, 1, await answers());
    backend.store.save(
      "a",
      backend.store.terms("a")!,
      await stellar.standing(VAULT, []),
      [await stellar.question(VAULT, 1)],
      stellar.now_,
    );
    working.get("a1")!({ at: OPENS_AT + 9_999, problem: "Too late to matter." });
    await job.finish();
    expect(view()).toMatchObject({ status: "waiting", problem: null });
    expect(backend.store.due("waiting", OPENS_AT + 3_600, 1, 1)).toHaveLength(1);

    async function answers() {
      stellar.now_ = OPENS_AT - 60;
      await stellar.sealAll(1, ["Kofi"]);
      stellar.now_ = OPENS_AT;
      return (await unlockAnswers(stellar, stellar.drand, VAULT, 1)).answers;
    }
  });

  it("tries again right away, and in silence, if the key isn't published yet", async () => {
    await save({ a: 1 });
    stellar.now_ = OPENS_AT;
    act.mockRejectedValue(new NotYet("Not yet."));
    for (let i = 0; i < 10; i += 1) {
      job.look();
      await job.finish();
      stellar.now_ += 1;
    }
    expect(act).toHaveBeenCalledTimes(10);
    expect(backend.store.view("a", stellar.now_)!.questions[0]!.problem).toBeNull();
    expect(console.log).not.toHaveBeenCalled();
  });

  it("never plans the next try for after the end", async () => {
    await save({ a: 1 });
    act.mockRejectedValue(new Error("down"));
    const tries: number[] = [];
    const end = OPENS_AT + DAY;
    stellar.now_ = end - 7_000;
    job = new OnTime(backend.store, backend.vaults, stellar.clock, {
      status: "asked",
      act,
      alreadyDone: [],
      slow: "Slow.",
      longestPause: 50_000,
    });
    for (; stellar.now_ < end + 600; stellar.now_ += 1) {
      const before = act.mock.calls.length;
      job.look();
      if (act.mock.calls.length > before) tries.push(end - stellar.now_);
      await job.finish();
    }
    expect(tries.slice(-6)).toEqual([2_906, 300, 240, 180, 120, 60]);
  });
});
