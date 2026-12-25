import { beforeEach, describe, expect, it, vi } from "vitest";

import { NotAVault, Refused } from "../src/errors.ts";
import { Latest } from "../src/vaults/latest.ts";
import { startBackend, work } from "./backend.ts";
import {
  DAY,
  EVERYONE,
  FakeStellar,
  keys,
  newAddress,
  OPENS_AT,
  POOL,
  quantum,
  USDC,
  VAULT,
  XLM,
} from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar();
  backend = startBackend(stellar);
});

describe("Vaults", () => {
  it("shows everything the app needs", async () => {
    await stellar.sealAll(stellar.ask(), ["Kofi"]);
    const view = await backend.vaults.view(VAULT);
    expect(view).toMatchObject({
      id: VAULT,
      needed: 2,
      wait: 3_600,
      assets: [{ code: "USDC", decimals: 7, balance: "100000000000" }],
      payees: [{ name: "Acme" }],
      contracts: [{ name: "Pool", address: POOL }],
      questions: [
        {
          id: 1,
          label: "Invoice 1042",
          status: "asked",
          opensAt: OPENS_AT,
          sealedBy: [keys.Kofi.publicKey()],
          answers: [],
          action: null,
        },
      ],
    });
    expect(view.signers.map(({ name, key }) => [name, key])).toEqual(
      (["Ama", "Kofi", "Esi"] as const).map((name) => [
        name,
        {
          ordinary: Buffer.from(keys[name].rawPublicKey()).toString("hex"),
          quantumSafe: name === "Esi" ? Buffer.from(quantum.fingerprint).toString("hex") : null,
        },
      ]),
    );
  });

  it("refuses an address that isn't a Lionmouth vault, and remembers nothing about it", async () => {
    await expect(backend.vaults.view("other")).rejects.toThrow(NotAVault);
    expect(backend.store.readAt("other")).toBeNull();
    expect(stellar.calls.standing).toBe(0);
  });

  it.each([
    ["another token under a name we know", { ...USDC, token: XLM.token }],
    ["a token we don't know", { code: "EURC", token: newAddress() }],
  ])("refuses a vault with %s, and sends nothing to it", async (_, asset) => {
    const { settings, payees } = await stellar.terms();
    const fake = stellar.addVault({ ...settings, payees, assets: [XLM, asset] });
    const message = `What this multisig calls ${asset.code} isn't an asset that Lionmouth knows. Don't put any money in this multisig.`;
    await expect(backend.vaults.view(fake)).rejects.toThrow(new NotAVault(message));
    const transaction = stellar.sign(() => "tx");
    await expect(backend.vaults.call(fake, { transaction })).rejects.toThrow(NotAVault);
    expect(stellar.calls.forward).toBe(0);
    expect(backend.store.readAt(fake)).toBeNull();
    expect(backend.store.followed(stellar.now_)).toEqual([]);
  });

  it("reads Stellar again only when its copy is old", async () => {
    await backend.vaults.view(VAULT);
    stellar.balance = 5n;
    stellar.now_ += 15;
    expect((await backend.vaults.view(VAULT)).assets[0]!.balance).toBe("100000000000");
    stellar.now_ += 1;
    expect((await backend.vaults.view(VAULT)).assets[0]!.balance).toBe("5");
  });

  it("shows an older copy when Stellar is down", async () => {
    await backend.vaults.view(VAULT);
    stellar.readerDown = true;
    stellar.now_ += 600;
    expect((await backend.vaults.view(VAULT)).id).toBe(VAULT);
  });

  it("doesn't read decided questions again", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    const { question } = stellar.calls;
    await backend.vaults.refresh(VAULT);
    expect(stellar.calls.question).toBe(question);
  });

  it("never goes back when a slow server gives an older reading", async () => {
    await stellar.sealAll(stellar.ask(), EVERYONE);
    const [standing, older] = await Promise.all([
      stellar.standing(VAULT, [USDC.token]),
      stellar.question(VAULT, 1),
    ]);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    const after = backend.vaults.saved(VAULT);
    expect(after.questions[0]!.status).toBe("done");
    backend.store.save(VAULT, backend.store.terms(VAULT)!, standing, [older], stellar.now_);
    expect(backend.vaults.saved(VAULT)).toEqual(after);
  });

  it("sends what a signer signed, and shows the vault as it is afterwards", async () => {
    const id = stellar.ask();
    const [first, second] = [await stellar.prepare(id, "Ama"), await stellar.prepare(id, "Ama")];
    const transaction = stellar.sign(() => stellar.seal(id, "Ama", first));
    const reply = await backend.vaults.call(VAULT, { transaction });
    expect(reply.transaction).toBe("tx-0001");
    expect(reply.vault.questions[0]!.sealedBy).toEqual([keys.Ama.publicKey()]);
    // The same one again is a success, but a second answer isn't.
    expect(await backend.vaults.call(VAULT, { transaction })).toEqual(reply);
    const other = stellar.sign(() => stellar.seal(id, "Ama", second));
    await expect(backend.vaults.call(VAULT, { transaction: other })).rejects.toThrow(Refused);
  });

  it("sends nothing to an address that isn't a vault", async () => {
    const transaction = stellar.sign(() => "tx");
    await expect(backend.vaults.call("other", { transaction })).rejects.toThrow(NotAVault);
    expect(stellar.calls.forward).toBe(0);
  });

  it("waits for a server that is behind, so the reply has what was just sent", async () => {
    await backend.vaults.view(VAULT);
    stellar.fallBehind();
    const { standing } = stellar;
    let looks = 0;
    vi.spyOn(stellar, "standing").mockImplementation((...call) => {
      looks += 1;
      if (looks === 4) stellar.catchUp();
      return standing.apply(stellar, call);
    });
    const ask = stellar.sign(() => {
      stellar.ask();
      return "tx";
    });
    const reply = await backend.vaults.call(VAULT, { transaction: ask });
    expect(reply.vault.questions).toHaveLength(1);
    // In the fourth look, the signers and lists still came from the server that was behind.
    expect(looks).toBe(5);

    const seal = await stellar.prepare(1, "Ama");
    stellar.fallBehind();
    looks = 2;
    const answer = stellar.sign(() => stellar.seal(1, "Ama", seal), 1);
    const { vault } = await backend.vaults.call(VAULT, { transaction: answer });
    expect(vault.questions[0]!.sealedBy).toEqual([keys.Ama.publicKey()]);
  });

  it("still says that a call went through if no server catches up", async () => {
    await backend.vaults.view(VAULT);
    stellar.fallBehind();
    const transaction = stellar.sign(() => stellar.deposit(5n));
    const reply = await backend.vaults.call(VAULT, { transaction });
    expect(reply).toMatchObject({ transaction: "tx-deposit", vault: { questions: [] } });
  });

  it("shows the copy it has when Stellar takes long, and the news when it comes", async () => {
    await backend.vaults.view(VAULT);
    stellar.deposit(5n);
    stellar.now_ += 60;
    let answer = () => {};
    const { standing } = stellar;
    vi.spyOn(stellar, "standing").mockImplementationOnce(async (...call) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return standing.apply(stellar, call);
    });
    const heard = vi.fn();
    backend.live.listen(VAULT, heard);
    expect((await backend.vaults.view(VAULT)).assets[0]!.balance).toBe("100000000000");
    expect(heard).not.toHaveBeenCalled();
    answer();
    await vi.waitFor(() => expect(heard).toHaveBeenCalled());
    expect(backend.vaults.saved(VAULT).assets[0]!.balance).toBe("100000000005");
  });

  it("shows the newest 50 questions, and any older one that can still change", async () => {
    stellar.now_ = OPENS_AT - 13 * DAY;
    stellar.ask(OPENS_AT);
    for (let i = 0; i < 70; i += 1) stellar.ask(stellar.now_ + 60);
    for (let i = 0; i < 70; i += 1) {
      stellar.now_ += 60;
      await stellar.open(VAULT, i + 2, []);
      if (i % 2 === 0) stellar.now_ -= 60;
    }
    const numbers = async () => (await backend.vaults.view(VAULT)).questions.map(({ id }) => id);
    const newest = Array.from({ length: 50 }, (_, i) => 71 - i);
    expect(await numbers()).toEqual([...newest, 1]);
    // Nothing changed, so none of them is read again.
    await backend.watcher.tick();
    const { question } = stellar.calls;
    stellar.now_ += 20;
    expect(await numbers()).toEqual([...newest, 1]);
    expect(stellar.calls.question).toBe(question);
  });

  it("reads no further back than where everything is over", async () => {
    stellar.now_ = OPENS_AT - 40 * DAY;
    for (let i = 0; i < 100; i += 1) stellar.ask(stellar.now_ + 60);
    stellar.now_ = OPENS_AT;
    for (let i = 0; i < 20; i += 1) stellar.ask(OPENS_AT + DAY);
    await backend.vaults.view(VAULT);
    expect(stellar.calls.question).toBe(50);
  });

  it("finds everything that was asked while nobody was listening", async () => {
    await backend.vaults.view(VAULT);
    for (let i = 0; i < 80; i += 1) stellar.ask();
    stellar.now_ += 60;
    expect((await backend.vaults.view(VAULT)).questions).toHaveLength(80);
  });

  it("reads open questions again only if it may have missed something", async () => {
    for (let i = 0; i < 30; i += 1) stellar.ask();
    await backend.vaults.view(VAULT);
    await backend.watcher.tick();
    stellar.calls.question = 0;
    stellar.now_ += 20;
    await backend.vaults.view(VAULT);
    expect(stellar.calls.question).toBe(0);
    await stellar.sealAll(7, ["Ama"]);
    await backend.watcher.tick();
    expect(stellar.calls.question).toBe(1);
    // Now the watcher has been silent for too long.
    stellar.now_ += 60;
    await backend.vaults.view(VAULT);
    expect(stellar.calls.question).toBe(31);
  });
});

describe("Latest", () => {
  it("runs once at a time, and once more for everyone who asked meanwhile", async () => {
    const finish: (() => void)[] = [];
    const latest = new Latest(() => new Promise((resolve) => finish.push(resolve)));
    const first = latest.run("a");
    const [second, third] = [latest.run("a"), latest.run("a")];
    void latest.run("b");
    expect(finish.length).toBe(2);
    expect(second).toBe(third);
    finish[0]!();
    await first;
    await vi.waitFor(() => expect(finish.length).toBe(3));
    finish[2]!();
    await second;
  });

  it("carries on after a failure", async () => {
    let runs = 0;
    const latest = new Latest(async () => {
      runs += 1;
      if (runs === 1) throw new Error("first");
    });
    const [first, second] = [latest.run("a"), latest.run("a")];
    await expect(first).rejects.toThrow("first");
    await second;
    await latest.run("a");
    expect(runs).toBe(3);
  });
});
