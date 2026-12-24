import type { Action } from "@lionmouth/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { pretendDrand } from "../../../packages/shared/test/drand.ts";
import { startBackend, work } from "./backend.ts";
import {
  change,
  EVERYONE,
  FakeStellar,
  keys,
  type Name,
  OPENS_AT,
  pay,
  signerOf,
  VAULT,
  WAIT,
} from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;
const printer = Keypair.random().publicKey();
const addPrinter = change({
  tag: "AddPayee",
  values: [{ name: "Kwik Print", wallet: printer }],
});
const replaceEsi = change({ tag: "ReplaceSigner", values: ["Esi", signerOf("Yaw")] });
const removeEsi = change({ tag: "RemoveSigner", values: ["Esi", 2] });

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  // Its questions open at different times, and the published round only opens one of them.
  stellar = new FakeStellar(pretendDrand(() => stellar.now_));
  backend = startBackend(stellar);
});

const view = () => backend.vaults.saved(VAULT);
const question = (id: number) => view().questions.find((one) => one.id === id)!;
const names = () => view().signers.map(({ name }) => name);
const vaultsOf = async (name: Name) =>
  (await backend.vaults.ofWallet(keys[name].publicKey())).vaults.map(({ id }) => id);

/** Has everyone here ask for the same thing, and lets the opener do its part. */
async function agree(action: Action, by: Name[] = EVERYONE): Promise<number> {
  const id = stellar.ask(Math.max(OPENS_AT, stellar.now_ + 600));
  await stellar.sealAll(id, by, action);
  await backend.vaults.view(VAULT);
  await backend.watcher.tick();
  stellar.now_ = Number(stellar.questions.get(id)!.question.opens_at);
  await work(backend.opener);
  return id;
}

async function afterTheWait(): Promise<void> {
  stellar.now_ += WAIT;
  await work(backend.runner);
}

describe("a vault that changes", () => {
  it("waits with a change that everyone agrees on, and then has the new payee", async () => {
    const id = await agree(addPrinter);
    expect(question(id)).toMatchObject({
      status: "waiting",
      action: { kind: "change", change: "add-payee", name: "Kwik Print", address: printer },
      waitsUntil: OPENS_AT + WAIT,
    });
    expect(view().payees).toHaveLength(1);
    await afterTheWait();
    expect(question(id).status).toBe("done");
    expect(view().payees.at(-1)).toEqual({ name: "Kwik Print", wallet: printer });
    await backend.watcher.tick();
    expect(question(id).history.at(-1)).toMatchObject({ kind: "changed" });
  });

  it("starts the wait at once if a signer's answer can't be used, so nobody can win time", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, EVERYONE, replaceEsi);
    stellar.spoil(id, "Esi");
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    expect(question(id)).toMatchObject({ status: "waiting", problem: null });
    // Nor does it look as if the last answer could make it any faster.
    await work(backend.runner);
    expect(question(id)).toMatchObject({ status: "waiting", problem: null });
  });

  it("shows who the signers are now, and calls off what was open", async () => {
    const id = await agree(replaceEsi);
    const open = stellar.ask(stellar.now_ + WAIT + 600);
    await stellar.sealAll(open, ["Ama", "Esi"]);
    await backend.watcher.tick();
    expect(await vaultsOf("Esi")).toEqual([VAULT]);
    expect(question(open).status).toBe("asked");

    await afterTheWait();
    expect(question(id).status).toBe("done");
    expect(names()).toEqual(["Ama", "Kofi", "Yaw"]);
    // The vault doesn't say this about each question, but its page has to.
    expect(question(open)).toMatchObject({
      status: "called-off",
      sealedBy: [keys.Ama.publicKey(), keys.Esi.publicKey()],
    });
    expect(await vaultsOf("Esi")).toEqual([]);
  });

  it("remembers who could answer a request, once the signers are others", async () => {
    const paid = stellar.ask();
    await stellar.sealAll(paid, ["Ama", "Kofi", "Esi"]);
    const added = await agree(change({ tag: "AddSigner", values: [signerOf("Yaw"), 3] }), [
      "Ama",
      "Kofi",
    ]);
    const open = stellar.ask(stellar.now_ + WAIT + 600);
    await backend.watcher.tick();
    expect(view().questions.map(({ former }) => former)).toEqual([null, null, null]);

    await afterTheWait();
    expect(view()).toMatchObject({ needed: 3 });
    const former = {
      signers: EVERYONE.map((name) => ({ name, wallet: keys[name].publicKey() })),
      needed: 2,
    };
    for (const id of [paid, added, open]) expect(question(id).former).toEqual(former);

    const next = stellar.ask(stellar.now_ + 600);
    await backend.watcher.tick();
    expect(question(next).former).toBeNull();
    // A later change of signers leaves the older requests as they are.
    await stellar.sealAll(next, ["Ama", "Kofi", "Yaw"], removeEsi);
    stellar.now_ += 600;
    await work(backend.opener);
    await afterTheWait();
    expect(names()).toEqual(["Ama", "Kofi", "Yaw"]);
    expect(question(next).former!.signers).toHaveLength(4);
    expect(question(paid).former).toEqual(former);
  });

  it("lists the vault for a new signer once they have used it", async () => {
    await agree(replaceEsi);
    await afterTheWait();
    // Anyone could make a vault that names Yaw.
    expect(await vaultsOf("Yaw")).toEqual([]);
    const id = stellar.ask(stellar.now_ + 600);
    await stellar.sealAll(id, ["Yaw", "Ama"]);
    await backend.watcher.tick();
    expect(question(id).sealedBy).toEqual([keys.Yaw.publicKey(), keys.Ama.publicKey()]);
    expect(await vaultsOf("Yaw")).toEqual([VAULT]);
    stellar.now_ += 600;
    await work(backend.opener);
    await afterTheWait();
    expect(stellar.paid).toHaveLength(1);
  });

  it("doesn't go back to the old signers when a server is behind", async () => {
    await agree(replaceEsi);
    const open = stellar.ask(stellar.now_ + WAIT + 600);
    await backend.watcher.tick();
    stellar.fallBehind();
    stellar.now_ += WAIT;
    const { terms } = stellar;
    let looks = 0;
    vi.spyOn(stellar, "terms").mockImplementation((vault) => {
      looks += 1;
      if (looks === 3) stellar.catchUp();
      return terms.call(stellar, vault);
    });
    await stellar.run(VAULT, 1);
    await backend.watcher.tick();
    expect(names()).toEqual(EVERYONE);
    for (let i = 0; i < 3; i += 1) await backend.watcher.tick();
    expect(names()).toEqual(["Ama", "Kofi", "Yaw"]);
    expect(question(open).status).toBe("called-off");

    const before = await terms.call(stellar, VAULT);
    vi.spyOn(stellar, "terms").mockResolvedValue({
      ...before,
      ledger: before.ledger - 5,
      settings: { ...before.settings, signers: EVERYONE.map(signerOf) },
    });
    await backend.vaults.refresh(VAULT);
    expect(names()).toEqual(["Ama", "Kofi", "Yaw"]);
  });

  it("says why a change that waited can't be made any more", async () => {
    const [first, second] = [stellar.ask(), stellar.ask()];
    for (const id of [first, second]) await stellar.sealAll(id, EVERYONE, addPrinter);
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    await afterTheWait();
    const [done, stuck] = [first, second].map(question);
    expect([done!.status, stuck!.status].sort()).toEqual(["done", "waiting"]);
    const { problem } = [done!, stuck!].find(({ status }) => status === "waiting")!;
    expect(problem).toMatch(/^The multisig can't make this change\. .* taken already\. .*Stop it/);
    expect(view().payees).toHaveLength(2);
  });

  it("says that a payee is gone when a payment to them can't go out", async () => {
    const id = stellar.ask();
    await stellar.sealAll(id, ["Ama", "Kofi"], pay());
    const removal = stellar.ask();
    await stellar.sealAll(removal, EVERYONE, change({ tag: "RemovePayee", values: ["Acme"] }));
    await backend.vaults.view(VAULT);
    stellar.now_ = OPENS_AT;
    await work(backend.opener);
    stellar.now_ += WAIT;
    await stellar.run(VAULT, removal);
    await work(backend.runner);
    expect(view().payees).toEqual([]);
    expect(question(id).problem).toMatch(/Acme was removed from the multisig's payees/);
    expect(stellar.paid).toEqual([]);
  });
});
