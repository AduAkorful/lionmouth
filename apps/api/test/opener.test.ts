import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startBackend } from "./backend.ts";
import { FakeStellar, keys, OPENS_AT, PAYMENT, VAULT, WAIT } from "./stellar.ts";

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
    await stellar.sealAll(stellar.ask(), ["Ama", "Kofi", "Esi"]);
    await backend.vaults.view(VAULT);

    stellar.now_ = OPENS_AT - 1;
    await backend.opener.tick();
    expect(stellar.calls.open).toBe(0);

    stellar.now_ = OPENS_AT;
    await backend.opener.tick();
    expect(stellar.paid).toEqual([PAYMENT]);
    expect(question()).toMatchObject({
      status: "paid",
      payment: { payee: "Acme", asset: "USDC", amount: "50000000000" },
      sealedBy: [keys.Ama.publicKey(), keys.Kofi.publicKey(), keys.Esi.publicKey()],
    });

    await backend.opener.tick();
    expect(stellar.calls.open).toBe(1);
  });

  it("closes a question nobody answered", async () => {
    stellar.ask();
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await backend.opener.tick();
    expect(question().status).toBe("no-match");
  });

  it("doesn't pay twice after a crash between sending and hearing back", async () => {
    const folder = mkdtempSync(join(tmpdir(), "lionmouth-"));
    const database = join(folder, "copy.db");
    try {
      await stellar.sealAll(stellar.ask(), ["Ama", "Kofi"]);
      backend = startBackend(stellar, database);
      await backend.vaults.view(VAULT);
      stellar.now_ = OPENS_AT;
      stellar.loseReplies = true;
      // The payment went through, but the backend stops before it learns that.
      const refresh = vi.spyOn(backend.vaults, "refresh").mockRejectedValue(new Error("crash"));
      await backend.opener.tick();
      refresh.mockRestore();
      expect(question().status).toBe("asked");
      backend.store.close();

      backend = startBackend(stellar, database);
      stellar.now_ += 60;
      await backend.opener.tick();
      expect(question().status).toBe("paid");
      expect(stellar.paid).toEqual([PAYMENT]);
      backend.store.close();
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it("accepts that someone else opened it first", async () => {
    await stellar.sealAll(stellar.ask(), ["Ama", "Kofi"]);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await Promise.all([backend.opener.tick(), startSecond()]);
    expect(stellar.paid).toEqual([PAYMENT]);
    expect(question()).toMatchObject({ status: "paid", problem: null });

    async function startSecond() {
      const second = startBackend(stellar);
      await second.vaults.view(VAULT);
      await second.opener.tick();
    }
  });

  it("waits for drand instead of deciding without the answers", async () => {
    await stellar.sealAll(stellar.ask(), ["Ama", "Kofi"]);
    await backend.vaults.view(VAULT);
    // Even when the vault would decide without missing answers.
    stellar.now_ = OPENS_AT + WAIT;
    const { get } = stellar.drand;
    stellar.drand.get = () => Promise.reject(new Error("drand is down"));
    await backend.opener.tick();
    await backend.opener.tick();
    expect(stellar.drand.asked).toEqual([]);
    expect(stellar.calls.open).toBe(0);

    stellar.drand.get = get;
    stellar.now_ += 2;
    await backend.opener.tick();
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
      await backend.opener.tick();
      if (down.mock.calls.length > before) tries.push(seconds);
      if (tries.length === 3) expect(question().problem).toBeNull();
      if (tries.length === 4) expect(question().problem).toContain("longer than usual");
      stellar.now_ += 1;
    }
    expect(tries).toEqual([0, 2, 6, 14, 30, 62, 126, 254, 510, 810, 1110]);
  });

  it("makes the payment wait when a locked copy was swapped", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi", "Esi"]);
    stellar.spoil(id, "Esi");
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await backend.opener.tick();
    expect(question()).toMatchObject({ status: "waiting", waitsUntil: OPENS_AT + WAIT });
    expect(stellar.paid).toEqual([]);
  });

  it("gives missing answers all the time they have before closing without them", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    stellar.spoil(id, "Kofi");
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await backend.opener.tick();
    expect(question()).toMatchObject({ status: "asked" });
    expect(question().problem).toContain("couldn't be unlocked");

    stellar.now_ = OPENS_AT + WAIT - 1;
    await backend.opener.tick();
    expect(stellar.calls.open).toBe(1);
    stellar.now_ += 1;
    await backend.opener.tick();
    expect(question()).toMatchObject({ status: "no-match", problem: null });
  });

  it("explains a payment the vault can't afford, and pays once it can", async () => {
    await stellar.sealAll(stellar.ask(), ["Ama", "Kofi"]);
    await backend.vaults.view(VAULT);
    stellar.balance = 1n;
    stellar.now_ = OPENS_AT;
    await backend.opener.tick();
    expect(question()).toMatchObject({
      status: "asked",
      problem: "The token refused the payment.",
    });

    stellar.balance = PAYMENT.amount;
    stellar.now_ += 2;
    await backend.opener.tick();
    expect(question()).toMatchObject({ status: "paid", problem: null });
    expect(stellar.balance).toBe(0n);
  });

  it("leaves expired questions alone", async () => {
    await stellar.sealAll(stellar.ask(), ["Ama", "Kofi"]);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT + WAIT + 86_400;
    await backend.opener.tick();
    expect(stellar.calls.open).toBe(0);
    expect(question()).toMatchObject({ status: "expired", problem: null });
  });
});
