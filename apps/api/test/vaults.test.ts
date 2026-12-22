import type { CallRequest } from "@lionmouth/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NotAVault, Refused } from "../src/errors.ts";
import type { SignedSeal } from "../src/stellar/sender.ts";
import { Latest } from "../src/vaults/latest.ts";
import { startBackend } from "./backend.ts";
import { FakeStellar, keys, OPENS_AT, VAULT } from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar();
  backend = startBackend(stellar);
});

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
function request(question: number, seal: SignedSeal): CallRequest {
  return {
    type: "seal",
    question,
    signer: seal.signer,
    hash: hex(seal.hash),
    signature: hex(seal.signature),
    locked: new TextDecoder().decode(seal.locked),
  };
}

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
      questions: [
        {
          id: 1,
          label: "Invoice 1042",
          status: "asked",
          opensAt: OPENS_AT,
          sealedBy: [keys.Kofi.publicKey()],
          answers: [],
          payment: null,
        },
      ],
    });
    expect(view.signers.map((signer) => signer.name)).toEqual(["Ama", "Kofi", "Esi"]);
  });

  it("refuses an address that isn't a Lionmouth vault, and remembers nothing about it", async () => {
    await expect(backend.vaults.view("other")).rejects.toThrow(NotAVault);
    expect(backend.store.readAt("other")).toBeNull();
    expect(stellar.calls.vault).toBe(0);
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
    await stellar.sealAll(stellar.ask(), ["Ama", "Kofi"]);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await backend.opener.tick();
    const { question } = stellar.calls;
    await backend.vaults.refresh(VAULT);
    expect(stellar.calls.question).toBe(question);
  });

  it("never moves a question back when a slow server gives an older reading", async () => {
    await stellar.sealAll(stellar.ask(), ["Ama", "Kofi"]);
    const [state, older] = [await stellar.vault(), await stellar.question(VAULT, 1)];
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await backend.opener.tick();
    backend.store.save(VAULT, state, [older], stellar.now_);
    expect(backend.vaults.saved(VAULT).questions[0]!.status).toBe("paid");
  });

  it("accepts the same answer twice, but not a different one", async () => {
    const id = stellar.ask();
    const [first, second] = [await stellar.prepare(id, "Ama"), await stellar.prepare(id, "Ama")];
    const reply = await backend.vaults.call(VAULT, request(id, first));
    expect(reply.transaction).toBe("tx-0001");
    expect(reply.vault.questions[0]!.sealedBy).toEqual([keys.Ama.publicKey()]);
    expect((await backend.vaults.call(VAULT, request(id, first))).transaction).toBeNull();
    await expect(backend.vaults.call(VAULT, request(id, second))).rejects.toThrow(Refused);
  });

  it("sends nothing to an address that isn't a vault", async () => {
    const seal = request(1, await stellar.prepare(stellar.ask(), "Ama"));
    await expect(backend.vaults.call("other", seal)).rejects.toThrow(NotAVault);
    expect(stellar.calls.seal).toBe(0);
  });

  it("shows at most the newest 50 questions", async () => {
    for (let i = 0; i < 60; i += 1) stellar.ask();
    const { questions } = await backend.vaults.view(VAULT);
    expect([questions.length, questions[0]!.id, questions.at(-1)!.id]).toEqual([50, 60, 11]);
    expect(stellar.calls.question).toBe(50);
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
