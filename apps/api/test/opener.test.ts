import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Refused } from "../src/errors.ts";
import { startBackend, work } from "./backend.ts";
import {
  call,
  DAY,
  EVERYONE,
  FakeStellar,
  HEAD_START,
  keys,
  OPENS_AT,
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

describe("Opener", () => {
  it("opens a question when its time comes, and not a second earlier", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE);
    await backend.vaults.view(VAULT);

    stellar.now_ = OPENS_AT - 1;
    await work(backend.opener);
    expect(stellar.calls.open).toBe(0);

    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(stellar.paid).toEqual([PAYMENT]);
    expect(question()).toMatchObject({
      status: "done",
      action: { kind: "pay", payee: "Acme", asset: "USDC", amount: "50000000000" },
      sealedBy: [keys.Ama.publicKey(), keys.Kofi.publicKey(), keys.Esi.publicKey()],
    });

    await work(backend.opener);
    expect(stellar.calls.open).toBe(1);
  });

  it("lets a payment wait if a signer never answered, so that they can still stop it", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(question()).toMatchObject({ status: "waiting", waitsUntil: OPENS_AT + WAIT });
    stellar.stop(id, "Esi");
    await backend.watcher.tick();
    expect(question()).toMatchObject({ status: "stopped", stoppedBy: keys.Esi.publicKey() });
    expect(stellar.paid).toEqual([]);
  });

  it("closes a question nobody answered", async () => {
    stellar.ask();
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(question().status).toBe("no-match");
  });

  it("doesn't pay twice after a crash between sending and hearing back", async () => {
    const folder = mkdtempSync(join(tmpdir(), "lionmouth-"));
    const database = join(folder, "copy.db");
    try {
      await stellar.sealAll(stellar.ask(), EVERYONE);
      backend = startBackend(stellar, database);
      await backend.vaults.view(VAULT);
      stellar.now_ = OPENS_AT;
      stellar.loseReplies = true;
      // The payment went through, but the backend stops before it learns that.
      const refresh = vi.spyOn(backend.vaults, "refresh").mockRejectedValue(new Error("crash"));
      await work(backend.opener);
      refresh.mockRestore();
      expect(question().status).toBe("asked");
      backend.database.close();

      backend = startBackend(stellar, database);
      stellar.now_ += 60;
      await work(backend.opener);
      expect(question().status).toBe("done");
      expect(stellar.paid).toEqual([PAYMENT]);
      backend.database.close();
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it("accepts that someone else opened it first", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await Promise.all([work(backend.opener), startSecond()]);
    expect(stellar.paid).toEqual([PAYMENT]);
    expect(question()).toMatchObject({ status: "done", problem: null });

    async function startSecond() {
      const second = startBackend(stellar);
      await second.vaults.view(VAULT);
      await work(second.opener);
    }
  });

  it("waits for drand instead of deciding without the answers", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE);
    await backend.vaults.view(VAULT);
    // Even when the vault would decide without missing answers.
    stellar.now_ = OPENS_AT + WAIT;
    const { get } = stellar.drand;
    stellar.drand.get = () => Promise.reject(new Error("drand is down"));
    await work(backend.opener);
    await work(backend.opener);
    expect(stellar.drand.asked).toEqual([]);
    expect(stellar.calls.open).toBe(0);

    stellar.drand.get = get;
    stellar.now_ += 2;
    await work(backend.opener);
    expect(stellar.paid).toEqual([PAYMENT]);
  });

  it("tries less often the longer something is in the way, and says so", async () => {
    await stellar.sealAll(stellar.ask(), ["Ama", "Kofi"]);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    const down = vi.spyOn(stellar.drand, "get").mockRejectedValue(new Error("drand is down"));
    const tries: number[] = [];
    for (let seconds = 0; seconds < 1_300; seconds += 1) {
      const before = down.mock.calls.length;
      await work(backend.opener);
      if (down.mock.calls.length > before) tries.push(seconds);
      if (tries.length === 3) expect(question().problem).toBeNull();
      if (tries.length === 4) {
        expect(question().problem).toContain("longer than usual. This can still go through");
      }
      stellar.now_ += 1;
    }
    expect(tries).toEqual([0, 2, 6, 14, 30, 62, 126, 254, 510, 810, 1110]);
  });

  it("goes on without a hidden answer as soon as the vault allows, and says when", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, EVERYONE);
    stellar.spoil(id, "Esi");
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(question()).toMatchObject({
      status: "asked",
      problem:
        "Esi's answer can't be unlocked. Ten minutes after the opening time, this goes on without it. " +
        "It then starts to wait, and any signer can stop it.",
    });

    stellar.now_ = OPENS_AT + HEAD_START - 1;
    await work(backend.opener);
    expect(stellar.calls.open).toBe(0);
    stellar.now_ += 1;
    await work(backend.opener);
    expect(question()).toMatchObject({
      status: "waiting",
      waitsUntil: OPENS_AT + HEAD_START + WAIT,
      problem: null,
    });
    expect(question().answers).toHaveLength(2);
    expect(stellar.paid).toEqual([]);
  });

  it("keeps saying why if the vault's clock is a little behind", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, EVERYONE);
    stellar.spoil(id, "Esi");
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    stellar.now_ = OPENS_AT + HEAD_START;
    vi.spyOn(stellar, "open").mockRejectedValueOnce(new Refused("AnswersMissing", "Not yet."));
    await work(backend.opener);
    expect(question().problem).toContain("Esi's answer can't be unlocked");
    stellar.now_ += 2;
    await work(backend.opener);
    expect(question()).toMatchObject({ status: "waiting", problem: null });
  });

  it("never sends an opening that can't be decided, and lets the question expire", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    stellar.spoil(id, "Kofi");
    await backend.vaults.view(VAULT);
    for (const after of [0, HEAD_START, WAIT, DAY - 1]) {
      stellar.now_ = OPENS_AT + after;
      await work(backend.opener);
      expect(question()).toMatchObject({
        status: "asked",
        expiresAt: OPENS_AT + DAY,
        problem:
          "Kofi's answer can't be unlocked, and nothing can be decided without it. " +
          "This can still go through until it expires. Stop it before you ask again: " +
          "any signer can, from ten minutes after the opening time.",
      });
    }
    stellar.now_ += 1;
    await work(backend.opener);
    expect(question()).toMatchObject({ status: "expired", action: null, problem: null });
    expect(stellar.calls.open).toBe(0);
  });

  it("names everyone whose answer can't be unlocked", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, EVERYONE);
    stellar.spoil(id, "Kofi");
    stellar.spoil(id, "Esi");
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(question().problem).toContain("Kofi's and Esi's answers can't be unlocked");
    expect(question().problem).toContain("without them");
  });

  it("waits ten minutes even for a hidden answer that can't change the result", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Kofi"]);
    stellar.spoil(id, "Kofi");
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(stellar.calls.open).toBe(0);
    expect(question()).toMatchObject({
      status: "asked",
      problem:
        "Kofi's answer can't be unlocked. Ten minutes after the opening time, this goes on without it.",
    });

    stellar.now_ = OPENS_AT + HEAD_START;
    await work(backend.opener);
    expect(stellar.calls.open).toBe(1);
    expect(question()).toMatchObject({ status: "no-match", problem: null });
  });

  it("never opens what a signer gave up on, not even when the hidden answer turns up", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama"]);
    const kofis = await stellar.prepare(id, "Kofi");
    stellar.seal(id, "Kofi", { ...kofis });
    stellar.spoil(id, "Kofi");
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT + HEAD_START;
    await work(backend.opener);
    stellar.stop(id, "Esi");
    await backend.watcher.tick();
    expect(question()).toMatchObject({
      status: "stopped",
      stoppedBy: keys.Esi.publicKey(),
      action: null,
      answers: [],
      problem: null,
    });
    expect(question().history.at(-1)).toMatchObject({
      kind: "stopped",
      signer: keys.Esi.publicKey(),
    });

    // She did something here, so from now on it is one of her vaults.
    expect((await backend.vaults.ofWallet(keys.Esi.publicKey())).vaults).toHaveLength(1);

    stellar.questions.get(id)!.seals.set(keys.Kofi.publicKey(), kofis);
    for (; stellar.now_ < OPENS_AT + DAY; stellar.now_ += 1_800) await work(backend.opener);
    expect(stellar.calls.open).toBe(0);
    expect(stellar.paid).toEqual([]);
  });

  it("accepts that a signer gave up on it at the very last moment", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT + HEAD_START;
    const { open } = stellar;
    vi.spyOn(stellar, "open").mockImplementationOnce((...call) => {
      stellar.stop(id, "Ama");
      return open.apply(stellar, call);
    });
    await work(backend.opener);
    expect(question()).toMatchObject({ status: "stopped", problem: null });
    expect(stellar.paid).toEqual([]);
    expect(String(vi.mocked(console.log).mock.calls)).not.toContain("has to wait");
  });

  it("looks at the vault first, because it may not have heard that a signer gave up", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT + HEAD_START;
    stellar.stop(id, "Esi");
    expect(question().status).toBe("asked");
    await work(backend.opener);
    expect(stellar.calls.open).toBe(0);
    expect(question()).toMatchObject({ status: "stopped", problem: null });
  });

  it("explains a payment the vault can't afford, and pays once it can", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE);
    await backend.vaults.view(VAULT);
    stellar.balance = 10_000_000n;
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(question()).toMatchObject({
      status: "asked",
      problem:
        "The vault holds 1 USDC, and this payment needs 5,000. Add 4,999 USDC and it goes out by " +
        "itself. This can still go through until it expires. Stop it before you ask again: any " +
        "signer can, from ten minutes after the opening time.",
      short: { asset: "USDC", amount: "49990000000" },
    });

    stellar.balance = PAYMENT.amount;
    stellar.now_ += 2;
    await work(backend.opener);
    expect(question()).toMatchObject({ status: "done", problem: null, short: null });
    expect(stellar.balance).toBe(0n);
  });

  it("says so if the vault holds enough and the payee can't be paid", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    vi.spyOn(stellar, "open").mockRejectedValueOnce(new Refused("PaymentFailed", "It failed."));
    await work(backend.opener);
    expect(question().problem).toContain(
      "The vault holds enough, so Acme's wallet probably can't receive USDC.",
    );
    expect(question().short).toBeNull();
  });

  it("makes the call everyone wrote", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE, call());
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(stellar.called).toEqual(["set_fee"]);
    expect(question()).toMatchObject({
      status: "done",
      action: {
        kind: "call",
        contract: "Pool",
        function: "set_fee",
        names: ["bps"],
        args: "AAAAEAAAAAEAAAABAAAAAwAAAMg=",
        money: [],
      },
    });
    expect(question().answers.map(({ action }) => action)).toEqual(
      EVERYONE.map(() => question().action),
    );
  });

  it.each([
    [
      "Contract, #3",
      "The call can't be made yet. Pool refuses it, with its own error 3. It is made by itself once Pool accepts it.",
    ],
    [
      "WasmVm, InvalidAction",
      "The call can't be made yet. Pool refuses it. It is made by itself once Pool accepts it.",
    ],
    [
      "Auth, InvalidAction",
      "The call can't be made. It asks for money or an approval that the answers don't name.",
    ],
  ])("explains a call that the contract refuses with %s", async (reason, says) => {
    await stellar.sealAll(stellar.ask(), EVERYONE, call());
    await backend.vaults.view(VAULT);
    stellar.contractSays = reason;
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(question()).toMatchObject({ status: "asked", short: null });
    expect(question().problem).toContain(says);

    stellar.contractSays = null;
    stellar.now_ += 2;
    await work(backend.opener);
    expect(question()).toMatchObject({ status: "done", problem: null });
  });

  it("says how much is missing for a call that takes money, counting all of it", async () => {
    const half = { ...PAYMENT, payee: "Pool", amount: PAYMENT.amount / 2n };
    await stellar.sealAll(stellar.ask(), EVERYONE, call({ money: [half, half] }));
    await backend.vaults.view(VAULT);
    stellar.balance = half.amount;
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(question().problem).toContain(
      "The vault holds 2,500 USDC, and this call needs 5,000. Add 2,500 USDC and it is made by itself.",
    );
    expect(question().short).toEqual({ asset: "USDC", amount: "25000000000" });
    stellar.balance = PAYMENT.amount;
    await backend.vaults.refresh(VAULT);
    await work(backend.opener);
    expect(question().status).toBe("done");
    expect(stellar.balance).toBe(0n);
  });

  it("counts two calls as different if only the money differs", async () => {
    const id = stellar.ask();
    const money = [{ ...PAYMENT, payee: "Pool" }];
    await stellar.sealAll(id, ["Ama"], call());
    await stellar.sealAll(id, ["Kofi"], call({ money }));
    await stellar.sealAll(id, ["Esi"], call({ contract: "Pool", names: ["fee"] }));
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(question().status).toBe("no-match");
    expect(stellar.called).toEqual([]);
  });

  it("pays nothing after a signer gave up on it, even when money comes in", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, EVERYONE);
    await backend.vaults.view(VAULT);
    stellar.balance = 1n;
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    stellar.now_ += HEAD_START;
    stellar.stop(id, "Kofi");
    stellar.balance = PAYMENT.amount;
    await backend.vaults.refresh(VAULT);
    const { open } = stellar.calls;
    await work(backend.opener);
    expect(stellar.calls.open).toBe(open);
    expect(question()).toMatchObject({ status: "stopped", action: null, problem: null });
  });

  it("opens a question until a day after its time, and leaves it alone from then on", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT + DAY;
    await work(backend.opener);
    expect(stellar.calls.open).toBe(0);
    expect(question()).toMatchObject({ status: "expired", problem: null });
    stellar.now_ -= 1;
    await work(backend.opener);
    expect(question().status).toBe("done");
  });

  it("shows who stopped a question that had already expired", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama"]);
    await backend.vaults.view(VAULT);
    await backend.watcher.tick();
    stellar.now_ = OPENS_AT + 2 * DAY;
    await backend.vaults.view(VAULT);
    expect(question().status).toBe("expired");
    stellar.stop(id, "Ama");
    await backend.watcher.tick();
    expect(question()).toMatchObject({ status: "stopped", stoppedBy: keys.Ama.publicKey() });
    const { question: reads } = stellar.calls;
    await backend.vaults.refresh(VAULT);
    expect(stellar.calls.question).toBe(reads);
  });
});
