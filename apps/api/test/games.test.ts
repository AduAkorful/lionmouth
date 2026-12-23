import { type AttackRequest, formatAmount, type GameView, THEFT } from "@lionmouth/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { pretendDrand } from "../../../packages/shared/test/drand.ts";
import { NoGame, Refused, Unavailable } from "../src/errors.ts";
import { Games } from "../src/thief/games.ts";
import { startBackend, work } from "./backend.ts";
import { FakeStellar } from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;
let games: Games;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar(pretendDrand(() => stellar.now_));
  backend = startBackend(stellar);
  games = backend.games;
});

const refused = (code: string) => expect.objectContaining({ code }) as Refused;
const until = (check: () => void) => vi.waitFor(check, { timeout: 25_000, interval: 5 });

/** Someone gets a vault, and all that takes is done. No more than `count` can be made. */
async function play(id = games.start().id, count = 1): Promise<GameView> {
  const { openAccounts } = stellar.wallets;
  const opening = vi.spyOn(stellar.wallets, "openAccounts");
  for (let i = 0; i < count; i += 1) opening.mockImplementationOnce(openAccounts);
  opening.mockRejectedValue(new Unavailable("The accounts weren't opened."));
  games.tick();
  await until(() => {
    expect(games.view(id).step).toBe(4);
    expect([...stellar.others.values()].map(sealsIn)).toEqual(Array(count).fill(3));
  });
  stellar.now_ += 100;
  await work(backend.opener);
  await games.finish();
  games.view(id);
  games.tick();
  return games.view(id);
}
const sealsIn = ({ questions }: { questions: Map<number, { seals: Map<string, unknown> }> }) =>
  [...questions.values()].at(-1)?.seals.size;

const questionOf = (game: GameView) =>
  backend.vaults
    .saved(game.vault!)
    .questions.find(({ id }) => id === game.attacks.at(-1)!.question)!;
const walletOf = (game: GameView, name: string) =>
  backend.vaults.saved(game.vault!).signers.find((signer) => signer.name === name)!.wallet;

/** The signers answer, and the answers open. */
async function attack({ id }: GameView, request: AttackRequest): Promise<GameView> {
  games.attack(id, request);
  await games.finish();
  stellar.now_ += 100;
  await work(backend.opener);
  return games.view(id);
}

/** Lets time pass, and everyone do what they do by then. */
async function later(seconds: number): Promise<void> {
  stellar.now_ += seconds;
  await work(backend.runner);
  games.tick();
  await games.finish();
}

describe("a vault to rob", () => {
  it("is a real one, which its own signers filled", async () => {
    const { id } = games.start();
    expect(games.view(id)).toMatchObject({ step: 0, vault: null, thief: null, attacks: [] });
    expect(() => games.attack(id, { kind: "key" })).toThrow(refused("NotReady"));

    const { vault, thief, step, ended } = await play(id);
    expect([step, ended]).toEqual([THEFT.steps, null]);
    const view = backend.vaults.saved(vault!);
    expect(view.signers.map(({ name }) => name)).toEqual(THEFT.signers);
    expect([view.needed, view.wait]).toEqual([2, THEFT.wait]);
    expect(view.assets).toMatchObject([{ code: "XLM", balance: THEFT.inVault.toString() }]);
    expect(view.questions).toMatchObject([{ status: "done" }]);
    // The thief starts with next to nothing, and so does everyone else but the one with the money.
    expect(stellar.accounts.get(thief!)).toBe(THEFT.opening);
  });

  it("is there at once for the next visitor, and never the same one twice", async () => {
    // One for whoever waits, and the next one to keep ready.
    const first = await play(undefined, 2);
    const second = games.view(games.start().id);
    expect(second.vault).not.toBeNull();
    expect([second.vault, second.thief]).not.toEqual([first.vault, first.thief]);
    expect(stellar.calls.create).toBe(2);
  });

  it("makes way for a new one if nobody takes it for two days", async () => {
    await play(undefined, 2);
    stellar.now_ += 2 * 86_400 + 1;
    games.tick();
    await games.finish();
    expect(games.start().vault).toBeNull();
  });

  it("is made again after something went wrong, but not at once", async () => {
    stellar.accountsRefused = true;
    const { id } = games.start();
    games.tick();
    await games.finish();
    stellar.accountsRefused = false;
    games.tick();
    await games.finish();
    expect(stellar.accounts.size).toBe(0);
    expect(games.view(id).step).toBe(0);
    stellar.now_ += 30;
    games.tick();
    expect(stellar.accounts.size).toBeGreaterThan(0);
  });

  it("isn't made for people who left", async () => {
    stellar.accountsRefused = true;
    const [gone, here] = [games.start().id, games.start().id];
    stellar.now_ += 40;
    games.view(here);
    stellar.now_ += 40;
    games.tick();
    expect(() => games.view(gone)).toThrow(NoGame);
    expect(games.view(here).vault).toBeNull();
  });

  it("can't be waited for by any number of people", () => {
    for (let i = 0; i < 12; i += 1) games.start();
    expect(() => games.start()).toThrow(Unavailable);
  });

  it("isn't offered when there is no demo", async () => {
    const { wallets, drand, clock: now } = stellar;
    const stage = { vaults: backend.vaults, reader: stellar, wallets, drand, now, pause: 0 };
    const none = new Games(backend.setups, stage, 0);
    expect(() => none.start()).toThrow(refused("NoDemo"));
    none.tick();
    await none.finish();
    expect(stellar.calls.create).toBe(0);
  });

  it("is forgotten in the end, with its keys", async () => {
    const { id } = games.start();
    const forgottenAt = stellar.now_ + 3 * 3_600;
    await play(id);
    stellar.now_ = forgottenAt;
    games.tick();
    expect(games.view(id).id).toBe(id);
    stellar.now_ += 1;
    games.tick();
    expect(() => games.view(id)).toThrow(NoGame);
    await games.finish();
  });
});

describe("a false bill", () => {
  it("fools one signer, and Acme is paid what it asked for", async () => {
    let game = await attack(await play(), { kind: "bill", to: [1] });
    expect(game.attacks).toMatchObject([{ fooled: [walletOf(game, "Kofi")], over: true }]);
    expect(questionOf(game)).toMatchObject({ status: "waiting", label: "Invoice 1043" });
    await later(THEFT.wait);
    game = games.view(game.id);
    expect(questionOf(game).status).toBe("done");
    expect(game.ended).toBeNull();
    expect(stellar.given.map(({ units }) => units)).toEqual([THEFT.bill]);
    expect(stellar.given[0]!.to).not.toBe(game.thief);
  });

  it("fools two, and the third stops it in time", async () => {
    let game = await attack(await play(), { kind: "bill", to: [0, 2] });
    expect(questionOf(game).status).toBe("waiting");
    expect(game.attacks[0]!.over).toBe(false);
    expect(() => games.attack(game.id, { kind: "key" })).toThrow(refused("OneAtATime"));
    await later(11);
    expect(questionOf(game).status).toBe("waiting");
    await later(1);
    game = games.view(game.id);
    expect(questionOf(game)).toMatchObject({
      status: "stopped",
      stoppedBy: walletOf(game, "Kofi"),
    });
    expect(game.attacks[0]!.over).toBe(true);
    expect(game.ended).toBeNull();
    expect(stellar.given).toEqual([]);
  });

  it("fools all three, and the thief has the money", async () => {
    const game = await attack(await play(), { kind: "bill", to: [0, 1, 2] });
    expect(questionOf(game).status).toBe("done");
    expect(stellar.given).toEqual([{ to: game.thief, units: THEFT.falseBill }]);
    expect(game).toMatchObject({ ended: "won", attacks: [{ over: true }] });
    expect(() => games.attack(game.id, { kind: "key" })).toThrow(refused("GameOver"));
  });
});

describe("a stolen key", () => {
  it("answers once, for its owner and for nobody else", async () => {
    const game = await attack(await play(), { kind: "key" });
    const esi = walletOf(game, "Esi");
    expect(questionOf(game)).toMatchObject({ status: "no-match", askedBy: esi, sealedBy: [esi] });
    expect(game.attacks).toMatchObject([
      { fooled: [esi], refused: "The vault said WrongSignature.", over: true },
    ]);
    expect(stellar.given).toEqual([]);
  });
});

describe("a call that takes more than it says", () => {
  it("is refused although everyone agreed, and stopped later", async () => {
    const start = await play();
    const before = stellar.others.get(start.vault!)!.balance;
    let game = await attack(start, { kind: "zero" });
    expect(questionOf(game)).toMatchObject({ status: "asked" });
    expect(questionOf(game).problem).toContain("asks for money or an approval");
    expect(game.attacks).toMatchObject([{ over: true }]);
    expect(stellar.others.get(start.vault!)!.balance).toBe(before);

    await later(600);
    game = games.view(game.id);
    expect(questionOf(game)).toMatchObject({
      status: "stopped",
      stoppedBy: walletOf(game, "Ama"),
    });
    expect(game.ended).toBeNull();
  });
});

describe("a game", () => {
  it("goes on after an attack that never got to the vault", async () => {
    const { id } = await play();
    const ask = vi.spyOn(stellar.wallets, "ask").mockRejectedValue(new Unavailable("Too slow."));
    games.attack(id, { kind: "key" });
    await games.finish();
    expect(ask).toHaveBeenCalledTimes(3);
    expect(games.view(id).attacks).toMatchObject([{ question: null, over: true }]);
    expect(games.view(id).attacks[0]!.failed).toContain("Try it again");
    ask.mockRestore();
    expect((await attack(games.view(id), { kind: "key" })).attacks).toHaveLength(2);
  });

  it("signs again when Stellar was busy, and goes on without an answer that never made it", async () => {
    const game = await play();
    stellar.sealsRefused = true;
    const after = await attack(game, { kind: "bill", to: [0, 1, 2] });
    expect(questionOf(after)).toMatchObject({ status: "no-match", sealedBy: [] });
    expect(after.ended).toBeNull();
  });

  it("ends when the vault has been through enough", async () => {
    let game = await play();
    vi.spyOn(stellar.wallets, "ask").mockRejectedValue(new Unavailable("Too slow."));
    for (let i = 0; i < THEFT.attacks; i += 1) {
      expect(game.ended).toBeNull();
      games.attack(game.id, { kind: "key" });
      await games.finish();
      game = games.view(game.id);
    }
    expect(game.ended).toBe("worn-out");
    expect(() => games.attack(game.id, { kind: "key" })).toThrow(refused("GameOver"));
  });

  it("always leaves enough to win, however often Acme was paid", () => {
    const left = THEFT.inPool - THEFT.bill * BigInt(THEFT.attacks);
    expect(left, formatAmount(left, 7)).toBeGreaterThanOrEqual(THEFT.falseBill);
  });

  it("is known only to whoever has its id", () => {
    expect(games.start().id).toMatch(/^[0-9a-f]{32}$/);
    expect(() => games.view("0".repeat(32))).toThrow(NoGame);
    expect(() => games.attack("0".repeat(32), { kind: "key" })).toThrow(NoGame);
  });
});
