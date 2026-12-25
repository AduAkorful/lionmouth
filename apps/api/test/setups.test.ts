import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  accountKey,
  ASSETS,
  type ErrorReply,
  type JoinRequest,
  hybridKey,
  type Key,
  KEY_SENTENCE,
  quantumSafeKey,
  type SetupReply,
  type SetupTerms,
  type SetupView,
  type WalletView,
  writeJoin,
} from "@lionmouth/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotAVault, Unavailable } from "../src/errors.ts";
import type { NewVault } from "../src/stellar/network.ts";
import { startBackend } from "./backend.ts";
import { FakeStellar, keys, type Name, newAddress, POOL, quantum } from "./stellar.ts";

const NAMES = ["Ama", "Kofi", "Esi"] as const;
const DAY = 86_400;
const TERMS: SetupTerms = {
  name: "Studio money",
  signers: NAMES.map((name) => ({ name, wallet: null })),
  needed: 2,
  wait: 3_600,
  assets: ["XLM", "USDC"],
  payees: [
    { name: "Osu Landlord", wallet: Keypair.random().publicKey() },
    { name: "Acme", wallet: Keypair.random().publicKey() },
  ],
  contracts: [{ name: "Pool", address: POOL }],
};

let folder: string;
let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  folder = mkdtempSync(join(tmpdir(), "lionmouth-"));
  stellar = new FakeStellar();
  backend = startBackend(stellar, join(folder, "copy.db"));
});
afterEach(() => {
  backend.database.close();
  rmSync(folder, { recursive: true });
  vi.restoreAllMocks();
});

/** Kills the backend and starts it again with the same database. */
function restart(): void {
  backend.database.close();
  backend = startBackend(stellar, join(folder, "copy.db"));
}

function ask(method: string, path: string, body?: unknown, code?: string) {
  return backend.app.request(`/api${path}`, {
    method,
    ...(code !== undefined && { headers: { Authorization: `Bearer ${code}` } }),
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}
/** What was refused, or the setup if nothing was. */
async function result(asked: Response | Promise<Response>): Promise<SetupView | string> {
  const reply = await asked;
  const said = (await reply.json()) as SetupView | ErrorReply;
  return "error" in said ? `${reply.status} ${said.error.code}` : said;
}

async function propose(terms = TERMS): Promise<{ id: string; code: string }> {
  const reply = await ask("POST", "/setups", { terms });
  expect(reply.status).toBe(201);
  const { setup, ownerCode } = (await reply.json()) as SetupReply;
  return { id: setup.id, code: ownerCode };
}

const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const QUANTUM = toHex(quantum.fingerprint);

function joining(id: string, seat: number, key: Keypair, terms = TERMS): JoinRequest {
  const signature = toHex(key.signMessage(writeJoin(id, terms, seat, null)));
  return { seat, wallet: key.publicKey(), signature, quantumSafe: null };
}
/** The same, by someone who will answer with a quantum-safe key as well. */
function joiningSafely(id: string, seat: number, key: Keypair, own = quantum): JoinRequest {
  const words = writeJoin(id, TERMS, seat, toHex(own.fingerprint));
  return {
    seat,
    wallet: key.publicKey(),
    signature: toHex(key.signMessage(words)),
    quantumSafe: { key: toHex(own.publicKey), signature: toHex(own.sign(words)) },
  };
}
const take = (id: string, name: (typeof NAMES)[number]) => {
  const join = name === "Esi" ? joiningSafely : joining;
  return result(ask("POST", `/setups/${id}/seats`, join(id, NAMES.indexOf(name), keys[name])));
};

/** A setup that everyone has joined. */
async function ready(): Promise<{ id: string; code: string }> {
  const setup = await propose();
  for (const name of NAMES) expect(await take(setup.id, name)).toMatchObject({ id: setup.id });
  return setup;
}
const create = (id: string, code: string) =>
  result(ask("POST", `/setups/${id}/vault`, undefined, code));
const vaultOf = (setup: SetupView | string) => (typeof setup === "string" ? setup : setup.vault);
const listed = async (name: Name) =>
  ((await (await ask("GET", `/wallets/${keys[name].publicKey()}/vaults`)).json()) as WalletView)
    .vaults;

describe("proposing a vault", () => {
  it("gives back the terms, free seats and a code that only its owner has", async () => {
    const { id, code } = await propose();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(code).toMatch(/^[0-9a-f]{64}$/);
    const setup = await result(ask("GET", `/setups/${id}`));
    expect(setup).toEqual({
      id,
      terms: TERMS,
      seats: NAMES.map((name) => ({ name, wallet: null, signature: null, quantumSafe: null })),
      vault: null,
      creating: false,
      createdAt: stellar.now_,
      expiresAt: stellar.now_ + 30 * DAY,
    });
    expect(JSON.stringify(setup)).not.toContain(code);
    const { owner_hash: hash, ...rest } = backend.database.prepare("SELECT * FROM setups").get()!;
    expect(hash).toEqual(new Uint8Array(createHash("sha256").update(code).digest()));
    expect(JSON.stringify(rest)).not.toContain(code);
  });

  it("refuses terms the vault wouldn't accept, and says why", async () => {
    const reply = await ask("POST", "/setups", { terms: { ...TERMS, needed: 3 } });
    expect(reply.status).toBe(409);
    expect(await reply.json()).toMatchObject({
      error: { code: "WrongTerms", message: expect.stringContaining("signatures") },
    });
  });

  it.each([
    ["nothing", undefined],
    ["no terms", {}],
    ["a missing field", { terms: { ...TERMS, wait: undefined } }],
    ["an extra field", { terms: { ...TERMS, admin: "me" } }],
    ["a number as text", { terms: { ...TERMS, needed: "2" } }],
  ])("refuses %s", async (_, body) => {
    expect(await result(ask("POST", "/setups", body))).toBe("400 BadRequest");
  });

  it("allows fewer proposals and new vaults than reads", async () => {
    const counts = { proposals: 0, vaults: 0, reads: 0 };
    const { id } = await propose();
    while ((await ask("POST", "/setups", {})).status !== 429) counts.proposals += 1;
    while ((await ask("POST", `/setups/${id}/vault`)).status !== 429) counts.vaults += 1;
    while ((await ask("GET", `/setups/${id}`)).status !== 429) counts.reads += 1;
    expect(counts.proposals + 1).toBe(10);
    expect(counts.vaults).toBe(12);
    expect(counts.reads).toBeGreaterThan(90);
  });

  it("deletes what wasn't finished after 30 days, and nothing else", async () => {
    const old = await propose();
    const { id, code } = await ready();
    await create(id, code);
    stellar.now_ += 30 * DAY - 1;
    await backend.keeper.tick();
    expect(await result(ask("GET", `/setups/${old.id}`))).toMatchObject({ id: old.id });
    stellar.now_ += 1;
    expect(await result(ask("GET", `/setups/${old.id}`))).toBe("404 NoSetup");
    await backend.keeper.tick();
    expect(backend.database.prepare("SELECT id FROM setups").all()).toEqual([{ id }]);
    expect(await result(ask("GET", `/setups/${id}`))).toMatchObject({ id });
  });
});

describe("taking a seat", () => {
  it("keeps the wallet and its signature for everyone to check", async () => {
    const { id } = await propose();
    const { wallet, signature } = joining(id, 1, keys.Kofi);
    const setup = (await take(id, "Kofi")) as SetupView;
    expect(setup.seats[1]).toEqual({ name: "Kofi", wallet, signature, quantumSafe: null });
    expect(setup.seats[0]!.wallet).toBeNull();
    expect(await take(id, "Kofi")).toEqual(setup);
  });

  it("keeps the fingerprint of a quantum-safe key, once it has seen that key sign", async () => {
    const { id } = await propose();
    const good = joiningSafely(id, 2, keys.Esi);
    const send = (body: unknown) => result(ask("POST", `/setups/${id}/seats`, body));
    const other = quantumSafeKey(keys.Kofi.signMessage(KEY_SENTENCE));
    const { quantumSafe: others } = joiningSafely(id, 2, keys.Esi, other);
    const { quantumSafe: elsewhere } = joiningSafely(id, 1, keys.Esi);
    for (const quantumSafe of [
      others,
      elsewhere,
      { ...good.quantumSafe!, key: others!.key },
      null,
    ]) {
      expect(await send({ ...good, quantumSafe })).toBe("409 WrongSignature");
    }
    expect(await send({ ...good, quantumSafe: { key: "00", signature: "00" } })).toBe(
      "400 BadRequest",
    );
    const setup = (await send(good)) as SetupView;
    expect(setup.seats[2]).toEqual({
      name: "Esi",
      wallet: keys.Esi.publicKey(),
      signature: good.signature,
      quantumSafe: QUANTUM,
    });
    // The same again changes nothing, but another key would.
    expect(await send(good)).toEqual(setup);
    expect(await send(joining(id, 2, keys.Esi))).toBe("409 SeatTaken");
    // The vault would count them as one signer.
    expect(await send(joiningSafely(id, 1, keys.Kofi))).toBe("409 AlreadyJoined");
  });

  it("refuses a seat that isn't there or isn't free", async () => {
    const { id } = await propose();
    await take(id, "Ama");
    const send = (body: unknown) => result(ask("POST", `/setups/${id}/seats`, body));
    expect(await send({ ...joining(id, 0, keys.Ama), seat: 3 })).toBe("409 NoSuchSeat");
    expect(await send(joining(id, 0, keys.Kofi))).toBe("409 SeatTaken");
    expect(await send(joining(id, 1, keys.Ama))).toBe("409 AlreadyJoined");
    expect(
      await result(ask("POST", `/setups/${"0".repeat(32)}/seats`, joining(id, 1, keys.Esi))),
    ).toBe("404 NoSetup");
  });

  it("refuses a signature by someone else, for another seat, setup or terms", async () => {
    const { id } = await propose();
    const other = await propose();
    const good = joining(id, 1, keys.Kofi);
    const wrong = [
      { ...good, wallet: keys.Esi.publicKey() },
      { ...good, seat: 2 },
      joining(other.id, 1, keys.Kofi),
      joining(id, 1, keys.Kofi, { ...TERMS, wait: 60 }),
    ];
    for (const body of wrong) {
      expect(await result(ask("POST", `/setups/${id}/seats`, body))).toBe("409 WrongSignature");
    }
    expect(backend.setups.view(id).seats.every((seat) => seat.wallet === null)).toBe(true);
  });

  it("keeps a seat for the wallet it was meant for, and that wallet for its seat", async () => {
    const [ama, ...others] = TERMS.signers;
    const terms = { ...TERMS, signers: [{ ...ama!, wallet: keys.Ama.publicKey() }, ...others] };
    const { id } = await propose(terms);
    const send = (seat: number, key: Keypair) =>
      result(ask("POST", `/setups/${id}/seats`, joining(id, seat, key, terms)));
    expect(await send(0, keys.Kofi)).toBe("409 WrongWallet");
    expect(await send(1, keys.Ama)).toBe("409 WrongWallet");
    expect(await send(0, keys.Ama)).toMatchObject({ id });
  });
});

describe("what only the owner may do", () => {
  it("frees a seat, so someone else can take it", async () => {
    const { id, code } = await ready();
    const setup = (await result(
      ask("DELETE", `/setups/${id}/seats/1`, undefined, code),
    )) as SetupView;
    expect(setup.seats.map((seat) => seat.wallet !== null)).toEqual([true, false, true]);
    expect(await create(id, code)).toBe("409 NotEveryone");
    expect(await result(ask("DELETE", `/setups/${id}/seats/7`, undefined, code))).toBe(
      "409 NoSuchSeat",
    );
  });

  it("cancels a setup", async () => {
    const { id, code } = await ready();
    const reply = await ask("DELETE", `/setups/${id}`, undefined, code);
    expect([reply.status, await reply.text()]).toEqual([204, ""]);
    expect(await result(ask("GET", `/setups/${id}`))).toBe("404 NoSetup");
    expect(backend.database.prepare("SELECT * FROM seats").all()).toEqual([]);
  });

  it("refuses everyone else, whatever they send", async () => {
    const { id, code } = await ready();
    const other = await propose();
    for (const wrong of [undefined, "", other.code, code.slice(1), code.toUpperCase()]) {
      expect(await create(id, wrong as string)).toBe("403 NotYours");
      expect(await result(ask("DELETE", `/setups/${id}`, undefined, wrong))).toBe("403 NotYours");
      expect(await result(ask("DELETE", `/setups/${id}/seats/0`, undefined, wrong))).toBe(
        "403 NotYours",
      );
    }
    expect(stellar.calls.create).toBe(0);
    expect(backend.setups.view(id).seats.every((seat) => seat.wallet !== null)).toBe(true);
  });
});

describe("creating the vault", () => {
  it("creates exactly what was agreed, and every signer finds it", async () => {
    const { id, code } = await ready();
    const vault = vaultOf(await create(id, code))!;
    const { settings, payees } = stellar.others.get(vault)!;
    expect(settings).toMatchObject({ name: "Studio money", rules: { needed: 2, wait: 3_600n } });
    expect(settings.signers).toEqual(
      NAMES.map((name) => ({
        name,
        wallet: keys[name].publicKey(),
        key:
          name === "Esi"
            ? hybridKey(keys.Esi.publicKey(), quantum.fingerprint)
            : accountKey(keys[name].publicKey()),
      })),
    );
    expect(settings.assets.map(({ token }) => token)).toEqual(ASSETS.map(({ token }) => token));
    expect(payees).toEqual(TERMS.payees);
    expect(settings.contracts).toEqual(TERMS.contracts);
    for (const name of NAMES) expect((await listed(name)).map((v) => v.id)).toEqual([vault]);
  });

  it("needs nobody to pay and nothing to call", async () => {
    const terms = { ...TERMS, payees: [], contracts: [] };
    const { id, code } = await propose(terms);
    for (const [seat, name] of NAMES.entries()) {
      await result(ask("POST", `/setups/${id}/seats`, joining(id, seat, keys[name], terms)));
    }
    const vault = vaultOf(await create(id, code))!;
    expect(stellar.others.get(vault)).toMatchObject({ payees: [], settings: { contracts: [] } });
    expect(await (await ask("GET", `/vaults/${vault}`)).json()).toMatchObject({
      payees: [],
      contracts: [],
    });
  });

  it("creates one vault however often it is asked", async () => {
    const { id, code } = await ready();
    const [first, second] = await Promise.all([create(id, code), create(id, code)]);
    const vault = vaultOf(first);
    expect(vault).toMatch(/^C/);
    expect([vaultOf(second), vaultOf(await create(id, code))]).toEqual([vault, vault]);
    expect(stellar.calls.create).toBe(1);
  });

  it("can't be undone", async () => {
    const { id, code } = await ready();
    await create(id, code);
    const free = ask("DELETE", `/setups/${id}/seats/0`, undefined, code);
    expect(await result(free)).toBe("409 AlreadyCreated");
    expect(await result(ask("DELETE", `/setups/${id}`, undefined, code))).toBe(
      "409 AlreadyCreated",
    );
    const late = ask("POST", `/setups/${id}/seats`, joining(id, 0, Keypair.random()));
    expect(await result(late)).toBe("409 AlreadyCreated");
    // Someone who never heard that they joined may still ask.
    expect(await take(id, "Ama")).toMatchObject({ id });
  });

  it("checks every signature again first", async () => {
    const { id, code } = await ready();
    const stranger = Keypair.random().publicKey();
    backend.database.prepare("UPDATE seats SET wallet = ? WHERE seat = 2").run(stranger);
    expect(await create(id, code)).toBe("409 WrongSignature");
    expect(stellar.calls.create).toBe(0);
  });

  it("never swaps a signer's quantum-safe key", async () => {
    const { id, code } = await ready();
    const change = backend.database.prepare("UPDATE seats SET quantum_safe = ? WHERE seat = 2");
    for (const key of ["ab".repeat(32), null]) {
      change.run(key);
      expect(await create(id, code)).toBe("409 WrongSignature");
    }
    change.run(QUANTUM);
    expect(vaultOf(await create(id, code))).toMatch(/^C/);
  });

  it("can be tried again if nothing was sent", async () => {
    const { id, code } = await ready();
    vi.spyOn(stellar, "create").mockRejectedValueOnce(new Unavailable("No fee account."));
    expect(await create(id, code)).toBe("503 Unavailable");
    expect(vaultOf(await create(id, code))).toMatch(/^C/);
  });

  it("finds the vault again when the news that it exists is lost", async () => {
    const { id, code } = await ready();
    stellar.loseReplies = true;
    expect(await create(id, code)).toBe("503 Unavailable");
    expect(vaultOf(backend.setups.view(id))).toBeNull();
    expect(vaultOf(await create(id, code))).toBe([...stellar.others.keys()][0]);
    expect(stellar.calls.create).toBe(1);
  });

  it("finds the vault again after a crash, without anyone asking", async () => {
    const { id, code } = await ready();
    stellar.loseReplies = true;
    await create(id, code);
    restart();
    await backend.keeper.tick();
    const [vault] = [...stellar.others.keys()];
    expect(backend.setups.view(id).vault).toBe(vault);
    expect((await listed("Esi")).map((v) => v.id)).toEqual([vault]);
    expect(stellar.calls.create).toBe(1);
  });

  it("finds a vault that appeared just before its setup expired", async () => {
    const { id, code } = await ready();
    stellar.now_ += 30 * DAY - 1;
    stellar.loseReplies = true;
    await create(id, code);
    stellar.now_ += DAY;
    await backend.keeper.tick();
    expect(backend.setups.view(id).vault).toBe([...stellar.others.keys()][0]);
  });

  it("creates no second vault while the first may still appear, and changes nothing", async () => {
    const { id, code } = await ready();
    vi.spyOn(stellar, "create").mockImplementationOnce(async (_, beforeSending) => {
      beforeSending(newAddress(), stellar.now_ + 30);
      throw new Unavailable("Stellar's servers stopped answering.");
    });
    await create(id, code);
    restart();
    const free = () => result(ask("DELETE", `/setups/${id}/seats/0`, undefined, code));
    stellar.now_ += 60;
    expect(await create(id, code)).toBe("503 Unavailable");
    expect(await free()).toBe("503 Unavailable");
    expect(await result(ask("DELETE", `/setups/${id}`, undefined, code))).toBe("503 Unavailable");
    expect(stellar.calls.create).toBe(0);

    stellar.now_ += 1;
    expect(vaultOf(await create(id, code))).toMatch(/^C/);
    expect(stellar.calls.create).toBe(1);
  });

  it("lets nobody change the signers while it is being created", async () => {
    const { id, code } = await ready();
    let finish = () => {};
    const { create: real } = stellar;
    vi.spyOn(stellar, "create").mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return real.apply(stellar, args);
    });
    const creating = create(id, code);
    const free = ask("DELETE", `/setups/${id}/seats/0`, undefined, code);
    expect(await result(free)).toBe("503 Unavailable");
    // The others see why nothing moves, and their app can put its buttons away.
    expect(await result(ask("GET", `/setups/${id}`))).toMatchObject({ creating: true });
    finish();
    expect(await creating).toMatchObject({ creating: false, vault: expect.stringMatching(/^C/) });
  });

  it("waits for servers that are a little behind", async () => {
    const { id, code } = await ready();
    const behind = vi.spyOn(stellar, "check");
    behind.mockRejectedValueOnce(new NotAVault()).mockRejectedValueOnce(new NotAVault());
    expect(vaultOf(await create(id, code))).toMatch(/^C/);
  });

  it.each(["check", "terms"] as const)(
    "keeps the vault when Stellar goes quiet before it is read back (%s)",
    async (step) => {
      const { id, code } = await ready();
      vi.spyOn(stellar, step).mockRejectedValueOnce(new Error("fetch failed"));
      expect(await create(id, code)).toBe("502 Unavailable");
      expect(backend.setups.view(id).vault).toBeNull();
      expect(vaultOf(await create(id, code))).toBe([...stellar.others.keys()][0]);
      expect(stellar.calls.create).toBe(1);
    },
  );

  const stranger = Keypair.random().publicKey();
  const withKey = ({ signers }: NewVault, key: (wallet: string) => Key) => ({
    signers: signers.map((signer, i) =>
      i === 0 ? { ...signer, key: key(signer.wallet) } : signer,
    ),
  });
  it.each<[string, (agreed: NewVault) => Partial<NewVault>]>([
    ["payee", ({ payees }) => ({ payees: [payees[0]!, { name: "Acme", wallet: stranger }] })],
    ["ordinary key", (agreed) => withKey(agreed, () => accountKey(stranger))],
    [
      "quantum-safe key",
      (agreed) => withKey(agreed, (wallet) => hybridKey(wallet, new Uint8Array(32).fill(7))),
    ],
  ])("never shows a vault with another %s than was agreed", async (_, change) => {
    const { id, code } = await ready();
    const { create: real } = stellar;
    vi.spyOn(stellar, "create").mockImplementationOnce((agreed, beforeSending) =>
      real.call(stellar, { ...agreed, ...change(agreed) }, beforeSending),
    );
    expect(await create(id, code)).toBe("409 NotAsAgreed");
    expect(backend.setups.view(id).vault).toBeNull();
    expect(await listed("Ama")).toEqual([]);
    const vault = vaultOf(await create(id, code));
    expect((await listed("Ama")).map((v) => v.id)).toEqual([vault]);
  });

  it("is found again after the copy is thrown away, and is as old as it was", async () => {
    const [first, second] = [await ready(), await ready()];
    const older = vaultOf(await create(first.id, first.code));
    stellar.now_ += 100;
    const newer = vaultOf(await create(second.id, second.code));
    backend.database.exec("PRAGMA user_version = 99");
    restart();
    expect(await listed("Ama")).toEqual([]);

    // Someone opens the older one first, and one can't be read for a moment.
    stellar.now_ += 100;
    await backend.vaults.view(older!);
    stellar.now_ += 100;
    vi.spyOn(stellar, "check").mockRejectedValueOnce(new Error("fetch failed"));
    await backend.keeper.tick();
    expect((await listed("Ama")).map((v) => v.id)).toEqual([older]);
    await backend.keeper.tick();
    expect((await listed("Ama")).map((v) => v.id)).toEqual([newer, older]);
  });

  it("doesn't keep looking for vaults with code we no longer work with", async () => {
    const { id, code } = await ready();
    const vault = vaultOf(await create(id, code))!;
    backend.database.exec("PRAGMA user_version = 99");
    restart();
    stellar.others.delete(vault);
    stellar.calls.check = 0;
    await backend.keeper.tick();
    await backend.keeper.tick();
    expect(stellar.calls.check).toBe(1);
  });
});
