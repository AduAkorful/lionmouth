import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Refused } from "../src/errors.ts";
import { unlockAnswers } from "../src/jobs/answers.ts";
import { startBackend, work } from "./backend.ts";
import {
  call,
  DAY,
  FakeStellar,
  HEAD_START,
  keys,
  OPENS_AT,
  pay,
  PAYMENT,
  VAULT,
  WAIT,
} from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar();
  backend = startBackend(stellar);
});
afterEach(() => vi.restoreAllMocks());

const question = () => backend.vaults.saved(VAULT).questions[0]!;
const UNTIL = OPENS_AT + WAIT;
const TOO_LITTLE =
  "The vault holds 0.0000001 USDC, and this payment needs 5,000. Add 4,999.9999999 USDC and it goes " +
  "out by itself. This can still go through until it expires. Stop it before you ask again: any " +
  "signer can.";

/** Ama and Kofi agree and Esi doesn't, so the payment has to wait. */
async function waitFor(action = pay()): Promise<number> {
  const id = stellar.ask();
  await stellar.sealAll(id, ["Ama", "Kofi"], action);
  await stellar.sealAll(id, ["Esi"], pay({ amount: 1n }));
  await backend.vaults.view(VAULT);
  stellar.now_ = OPENS_AT;
  await work(backend.opener);
  expect(question()).toMatchObject({ status: "waiting", waitsUntil: UNTIL, stoppedBy: null });
  return id;
}

describe("Runner", () => {
  it("pays once the wait is over, and not a second earlier", async () => {
    await waitFor();
    stellar.now_ = UNTIL - 1;
    await work(backend.runner);
    expect(stellar.calls.run).toBe(0);

    stellar.now_ = UNTIL;
    await work(backend.runner);
    expect(stellar.paid).toEqual([PAYMENT]);
    expect(question()).toMatchObject({ status: "done", waitsUntil: null, problem: null });

    await work(backend.runner);
    expect(stellar.calls.run).toBe(1);
  });

  it("makes a call once the wait is over", async () => {
    await waitFor(call());
    expect(question().action).toMatchObject({
      kind: "call",
      contract: "Pool",
      function: "set_fee",
    });
    stellar.now_ = UNTIL;
    await work(backend.runner);
    expect(stellar.called).toEqual(["set_fee"]);
    expect(question()).toMatchObject({ status: "done", problem: null });
    await backend.watcher.tick();
    expect(question().history.at(-1)).toMatchObject({ kind: "called", signer: null });
  });

  it("never pays what a signer stopped, and shows who did", async () => {
    const id = await waitFor();
    stellar.stop(id, "Esi");
    stellar.now_ = UNTIL;
    await work(backend.runner);
    expect(stellar.calls.run).toBe(0);
    expect(question()).toMatchObject({
      status: "stopped",
      stoppedBy: keys.Esi.publicKey(),
      action: { kind: "pay", payee: "Acme", amount: String(PAYMENT.amount) },
      waitsUntil: null,
    });
    await backend.watcher.tick();
    expect(question().history.at(-1)).toMatchObject({
      kind: "stopped",
      signer: keys.Esi.publicKey(),
    });
  });

  it("accepts that a signer stopped it at the very last moment", async () => {
    const id = await waitFor();
    stellar.now_ = UNTIL;
    vi.spyOn(stellar, "run").mockImplementationOnce(async () => {
      stellar.stop(id, "Ama");
      throw new Refused("NotWaiting", "Nothing is waiting.");
    });
    await work(backend.runner);
    expect(question()).toMatchObject({ status: "stopped", problem: null });
    expect(stellar.paid).toEqual([]);
    expect(String(vi.mocked(console.log).mock.calls)).not.toContain("has to wait");
  });

  it("doesn't pay twice after a crash between sending and hearing back", async () => {
    const folder = mkdtempSync(join(tmpdir(), "lionmouth-"));
    const file = join(folder, "copy.db");
    try {
      backend = startBackend(stellar, file);
      await waitFor();
      stellar.now_ = UNTIL;
      stellar.loseReplies = true;
      const refresh = vi.spyOn(backend.vaults, "refresh").mockRejectedValue(new Error("crash"));
      await work(backend.runner);
      refresh.mockRestore();
      expect(question().status).toBe("waiting");
      backend.database.close();

      backend = startBackend(stellar, file);
      stellar.now_ += 60;
      await work(backend.runner);
      expect(question().status).toBe("done");
      expect(stellar.paid).toEqual([PAYMENT]);
      expect(stellar.calls.run).toBe(1);
      backend.database.close();
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it("says why a payment can't go out, tries ever less often, and pays when money comes in", async () => {
    await waitFor();
    stellar.balance = 1n;
    stellar.now_ = UNTIL;
    const tries: number[] = [];
    for (let seconds = 0; seconds < 12_000; seconds += 1) {
      const { run } = stellar.calls;
      await work(backend.runner);
      if (stellar.calls.run > run) tries.push(seconds);
      stellar.now_ += 1;
    }
    expect(tries).toEqual([0, 1, 5, 13, 29, 61, 125, 253, 509, 1021, 2045, 4093, 7693, 11293]);
    expect(question()).toMatchObject({
      status: "waiting",
      problem: TOO_LITTLE,
    });

    stellar.balance = PAYMENT.amount;
    await backend.vaults.view(VAULT);
    await work(backend.runner);
    expect(stellar.paid).toEqual([PAYMENT]);
    expect(question()).toMatchObject({ status: "done", problem: null });
  });

  it("tries until a day after the wait, and then says that it expired", async () => {
    await waitFor();
    expect(question().expiresAt).toBe(UNTIL + DAY);
    stellar.balance = 1n;
    stellar.now_ = UNTIL + DAY - 1;
    await work(backend.runner);
    expect(stellar.calls.run).toBe(1);
    expect(question().status).toBe("waiting");

    stellar.balance = PAYMENT.amount;
    stellar.now_ += 1;
    await work(backend.runner);
    expect(stellar.calls.run).toBe(1);
    expect(question()).toMatchObject({
      status: "expired",
      action: { kind: "pay", payee: "Acme", amount: String(PAYMENT.amount) },
      problem: null,
    });
    expect(question().answers).toHaveLength(3);
  });

  it("notices a payment that someone made just before it expired", async () => {
    const id = await waitFor();
    stellar.now_ = UNTIL + DAY - 1;
    await stellar.run(VAULT, id);
    // Nothing told us, for example because we were away.
    stellar.now_ += 3 * DAY;
    expect(question().status).toBe("expired");
    expect((await backend.vaults.view(VAULT)).questions[0]!.status).toBe("done");
  });

  it("stops reading a payment that has expired for good", async () => {
    await waitFor();
    stellar.now_ = UNTIL + DAY + 59;
    await backend.vaults.view(VAULT);
    const { question: reads } = stellar.calls;
    stellar.now_ += 16;
    // Until we have seen how it ended, we follow the vault even if nobody looks at it any more.
    expect(backend.store.followed(stellar.now_ + 7 * DAY)).toEqual([VAULT]);
    await backend.vaults.view(VAULT);
    expect(stellar.calls.question).toBe(reads + 1);
    expect(backend.store.followed(stellar.now_ + 7 * DAY)).toEqual([]);
    stellar.now_ += 16;
    await backend.vaults.view(VAULT);
    expect(stellar.calls.question).toBe(reads + 1);
  });

  it("settles a payment that newer questions have pushed off the page", async () => {
    await waitFor();
    for (let i = 0; i < 60; i += 1) stellar.ask(stellar.now_ + DAY);
    await backend.vaults.refresh(VAULT);
    stellar.now_ = UNTIL;
    await work(backend.runner);
    await work(backend.runner);
    expect(stellar.paid).toEqual([PAYMENT]);
    expect(backend.store.due("waiting", stellar.now_, 5, 5)).toEqual([]);
  });
});

describe("answers that someone left out", () => {
  const OPENED_AT = OPENS_AT + HEAD_START;
  const UNTIL = OPENED_AT + WAIT;

  /** Someone opens the question as early as the vault allows, without Esi's answer. */
  async function openWithoutEsi(amount = PAYMENT.amount): Promise<number> {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    await stellar.sealAll(id, ["Esi"], pay({ amount }));
    stellar.now_ = OPENED_AT;
    const { answers } = await unlockAnswers(stellar, stellar.drand, VAULT, id);
    await stellar.open(VAULT, id, answers.slice(0, 2));
    stellar.calls.open = 0;
    return id;
  }

  it("adds them at once, so everyone can see them while the payment waits", async () => {
    await openWithoutEsi(1n);
    await backend.vaults.view(VAULT);
    expect(question().answers).toHaveLength(2);
    await work(backend.runner);
    expect(question()).toMatchObject({
      status: "waiting",
      waitsUntil: UNTIL,
      action: { amount: String(PAYMENT.amount) },
    });
    expect(question().answers.map(({ action }) => action.kind === "pay" && action.amount)).toEqual([
      String(PAYMENT.amount),
      String(PAYMENT.amount),
      "1",
    ]);

    stellar.now_ = UNTIL - 1;
    await work(backend.runner);
    expect(stellar.calls).toMatchObject({ open: 1, run: 0 });
    stellar.now_ = UNTIL;
    await work(backend.runner);
    expect(stellar.paid).toEqual([PAYMENT]);
  });

  it("pays at once if everyone agreed after all", async () => {
    await openWithoutEsi();
    await backend.vaults.view(VAULT);
    await work(backend.runner);
    expect(question().status).toBe("done");
    expect(stellar.paid).toEqual([PAYMENT]);
  });

  it("warns that an answer nobody can unlock could still cut the wait short", async () => {
    const id = await openWithoutEsi();
    stellar.spoil(id, "Esi");
    await backend.vaults.view(VAULT);
    await work(backend.runner);
    expect(stellar.calls.open).toBe(0);
    expect(question()).toMatchObject({
      status: "waiting",
      problem:
        "Esi's answer can't be unlocked. If it turns up and agrees with the others, this is done " +
        "at once, without waiting any longer. Until then, any signer can stop it.",
    });
    const { question: reads } = stellar.calls;
    stellar.now_ = UNTIL - 1;
    await work(backend.runner);
    expect(stellar.calls.question).toBe(reads);
    stellar.now_ = UNTIL;
    await work(backend.runner);
    expect(question()).toMatchObject({ status: "done", problem: null });
  });

  it.each([
    ["the others disagree anyway", true],
    ["another signer never answered", false],
  ])("says nothing about such an answer if %s", async (_, esiDiffers) => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    if (esiDiffers) await stellar.sealAll(id, ["Esi"], pay({ amount: 1n }));
    stellar.now_ = OPENS_AT;
    const { answers } = await unlockAnswers(stellar, stellar.drand, VAULT, id);
    await stellar.open(VAULT, id, answers);

    // This takes a vault with a fourth signer, whose locked answer is noise.
    const state = await stellar.terms();
    const yaw = {
      ...state.settings.signers[0]!,
      name: "Yaw",
      wallet: Keypair.random().publicKey(),
    };
    const settings = { ...state.settings, signers: [...state.settings.signers, yaw] };
    vi.spyOn(stellar, "terms").mockResolvedValue({ ...state, settings });
    const noise = { hash: new Uint8Array(32), locked: new Uint8Array(700) };
    stellar.questions.get(id)!.seals.set(yaw.wallet, noise);
    await backend.vaults.view(VAULT);
    const { question: reads } = stellar.calls;
    await work(backend.runner);
    expect(stellar.calls.question).toBeGreaterThan(reads);
    expect(question()).toMatchObject({ status: "waiting", problem: null });
  });

  it("says why the payment can't go out yet, and still pays when the wait is over", async () => {
    await openWithoutEsi();
    stellar.balance = 1n;
    await backend.vaults.view(VAULT);
    for (; stellar.now_ < UNTIL; stellar.now_ += 10) await work(backend.runner);
    expect(question()).toMatchObject({
      status: "waiting",
      problem: TOO_LITTLE,
    });
    expect(stellar.calls.run).toBe(0);
    stellar.balance = PAYMENT.amount;
    await work(backend.runner);
    expect(stellar.calls.run).toBe(1);
    expect(stellar.paid).toEqual([PAYMENT]);
  });
});
