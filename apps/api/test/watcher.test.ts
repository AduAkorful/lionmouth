import { beforeEach, describe, expect, it, vi } from "vitest";

import { startBackend } from "./backend.ts";
import { FakeStellar, VAULT } from "./stellar.ts";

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

  it("goes over the same changes again if it was interrupted", async () => {
    const id = stellar.ask();
    await backend.vaults.view(VAULT);
    await backend.watcher.tick();
    const bookmark = backend.store.bookmark();

    await stellar.sealAll(id, ["Ama"]);
    vi.spyOn(stellar, "vault").mockRejectedValueOnce(new Error("down"));
    await expect(backend.watcher.tick()).rejects.toThrow("down");
    expect(backend.store.bookmark()).toBe(bookmark);

    await backend.watcher.tick();
    expect(kinds()).toEqual(["asked", "sealed"]);
    expect(backend.vaults.saved(VAULT).questions[0]!.sealedBy.length).toBe(1);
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
