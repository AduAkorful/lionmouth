import { beforeEach, describe, expect, it, vi } from "vitest";

import { startBackend, work } from "./backend.ts";
import { DAY, EVERYONE, FakeStellar, OPENS_AT, PAYMENT, VAULT } from "./stellar.ts";

const ACME = [{ name: "Acme", wallet: VAULT }];

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar();
  backend = startBackend(stellar);
});

const kinds = () => backend.vaults.saved(VAULT).questions[0]!.history.map((change) => change.kind);

describe("Watcher", () => {
  it("adds what happened before we met a vault, and what happens after", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama"]);
    await backend.vaults.view(VAULT);
    await backend.watcher.tick();
    expect(kinds()).toEqual(["asked", "sealed"]);

    await stellar.sealAll(id, ["Kofi"]);
    await backend.watcher.tick();
    expect(kinds()).toEqual(["asked", "sealed", "sealed"]);
    expect(backend.vaults.saved(VAULT).questions[0]!.sealedBy.length).toBe(2);
  });

  it("tells open pages about calls that others sent", async () => {
    stellar.ask();
    await backend.vaults.view(VAULT);
    await backend.watcher.tick();
    const heard = vi.fn();
    const stop = backend.live.listen(VAULT, heard);
    await backend.watcher.tick();
    expect(heard).not.toHaveBeenCalled();
    stellar.ask();
    await backend.watcher.tick();
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    stellar.ask();
    await backend.watcher.tick();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  const sealed = () => backend.vaults.saved(VAULT).questions[0]!.sealedBy.length;

  it("reads what changed again until it has it, whatever goes wrong", async () => {
    const id = stellar.ask();
    await backend.vaults.view(VAULT);
    await backend.watcher.tick();

    await stellar.sealAll(id, ["Ama"]);
    vi.spyOn(stellar, "question").mockRejectedValueOnce(new Error("down"));
    await backend.watcher.tick();
    expect(kinds()).toEqual(["asked", "sealed"]);
    expect(sealed()).toBe(0);
    await backend.watcher.tick();
    expect(sealed()).toBe(1);

    // This time the server we read from is behind the one that told us.
    stellar.fallBehind();
    await stellar.sealAll(id, ["Kofi"]);
    await backend.watcher.tick();
    expect(sealed()).toBe(1);
    stellar.catchUp();
    await backend.watcher.tick();
    expect(sealed()).toBe(2);
    const { question } = stellar.calls;
    await backend.watcher.tick();
    expect(stellar.calls.question).toBe(question);
  });

  it("goes on with the other vaults if one can't be read", async () => {
    stellar.ask();
    await backend.vaults.view(VAULT);
    const other = stellar.addVault({ ...(await stellar.terms()).settings, payees: ACME });
    await backend.vaults.view(other);
    await backend.watcher.tick();
    backend.store.expect(other, 0, stellar.ledger);
    const { standing } = stellar;
    vi.spyOn(stellar, "standing").mockImplementation((vault, tokens) =>
      vault === other ? Promise.reject(new Error("broken")) : standing.call(stellar, vault, tokens),
    );
    await stellar.sealAll(1, ["Ama"]);
    await backend.watcher.tick();
    expect(sealed()).toBe(1);
  });

  it("looks once more at what expired, because it may have been decided just before", async () => {
    const id = stellar.ask();
    await backend.vaults.view(VAULT);
    await backend.watcher.tick();
    stellar.now_ = OPENS_AT + DAY - 1;
    await stellar.open(VAULT, id, []);
    // We were away for so long that Stellar has forgotten what was announced.
    stellar.changes.length = 0;
    stellar.now_ += 9 * DAY;
    await backend.watcher.tick();
    expect(backend.vaults.saved(VAULT).questions[0]!.status).toBe("no-match");
    const { question } = stellar.calls;
    await backend.watcher.tick();
    expect(stellar.calls.question).toBe(question);
  });

  it("looks for money about once a minute while a payment lacks it", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE);
    await backend.vaults.view(VAULT);
    stellar.balance = 1n;
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(backend.vaults.saved(VAULT).questions[0]!.short).not.toBeNull();
    stellar.now_ += 1_000;
    await work(backend.opener);
    stellar.calls.standing = 0;
    for (let i = 0; i < 60; i += 1) {
      stellar.now_ += 4;
      await backend.watcher.tick();
    }
    expect(stellar.calls.standing).toBe(4);
    stellar.balance = PAYMENT.amount;
    stellar.now_ += 60;
    await backend.watcher.tick();
    await work(backend.opener);
    expect(stellar.paid).toEqual([PAYMENT]);
  });

  it("stops following a vault nobody has looked at for a week", async () => {
    await backend.vaults.view(VAULT);
    await backend.watcher.tick();
    const { since } = stellar.calls;
    stellar.now_ += 7 * 86_400;
    await backend.watcher.tick();
    expect(stellar.calls.since).toBe(since);
  });
});
