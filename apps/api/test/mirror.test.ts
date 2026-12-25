import { DatabaseSync } from "node:sqlite";

import { beforeEach, describe, expect, it } from "vitest";

import { Unavailable } from "../src/errors.ts";
import { ReminderStore } from "../src/reminders/reminder-store.ts";
import { SetupStore } from "../src/setups/setup-store.ts";
import { openDatabase, tablesIn, together } from "../src/vaults/database.ts";
import { Mirror, type Remote, type Statement } from "../src/vaults/mirror.ts";
import { savedTerms, Store } from "../src/vaults/store.ts";
import { FakeStellar, VAULT } from "./stellar.ts";

const SETUP = "0f".repeat(16);
const TERMS = {
  name: "Studio money",
  signers: ["Ama", "Kofi", "Esi"].map((name) => ({ name, wallet: null })),
  needed: 2,
  wait: 60,
  assets: ["XLM"],
  payees: [{ name: "Acme", wallet: VAULT }],
  contracts: [],
};
const DEVICE = { endpoint: "https://push.example/1", p256dh: "p", auth: "a" };

/** Stands in for Turso, with the same kind of database behind it. */
class FakeTurso {
  readonly db = new DatabaseSync(":memory:");
  readonly batches: (readonly Statement[])[] = [];
  /** Runs before each batch. It can fail, or keep the batch waiting. */
  before: (statements: readonly Statement[]) => Promise<void> | void = () => {};

  readonly remote: Remote = async (statements) => {
    await this.before(statements);
    this.batches.push(statements);
    const results: Awaited<ReturnType<Remote>> = [];
    together(this.db, () => {
      for (const { sql, args = [] } of statements) results.push(this.db.prepare(sql).all(...args));
    });
    return results;
  };

  rows(table: string) {
    return this.db.prepare(`SELECT * FROM "${table}" ORDER BY 1, 2`).all();
  }
}

/** A server that has just started. */
async function start(turso: FakeTurso) {
  const db = openDatabase(":memory:");
  const mirror = await Mirror.open(db, turso.remote);
  return {
    db,
    mirror,
    store: new Store(db),
    setups: new SetupStore(db),
    reminders: new ReminderStore(db),
  };
}
type Server = Awaited<ReturnType<typeof start>>;

/** Puts something into every table. */
async function fill({ store, setups, reminders }: Server) {
  const stellar = new FakeStellar();
  stellar.ask();
  const [terms, standing] = [
    savedTerms(await stellar.terms()),
    await stellar.standing(VAULT, []),
  ] as const;
  const question = await stellar.question(VAULT, 1);
  setups.add(SETUP, TERMS, new Uint8Array([7, 0, 255]), 5, 500);
  setups.takeSeat(SETUP, 0, "wallet 0", "signature", null);
  setups.takeSeat(SETUP, 1, "wallet 1", "signature", "quantum");
  setups.addAttempt(SETUP, { vault: "attempt", until: 9 });
  store.save(VAULT, terms, standing, [question], 10);
  store.expect(VAULT, 99, 1_000);
  store.setBookmark("here");
  store.addChanges([
    {
      id: "1",
      vault: VAULT,
      question: 1,
      kind: "asked",
      signer: "Ama",
      transaction: "t",
      at: 3,
      ledger: 1,
    },
  ]);
  reminders.pushKey();
  const [ama] = terms.signers;
  reminders.add(ama!.wallet, DEVICE, 10);
}

const everything = (db: DatabaseSync) =>
  Object.fromEntries(
    tablesIn(db)
      .filter((table) => table !== "lionmouth")
      .map((table) => [table, db.prepare(`SELECT * FROM "${table}" ORDER BY 1, 2`).all()]),
  );

let turso: FakeTurso;
beforeEach(() => {
  turso = new FakeTurso();
});

describe("the database in Turso", () => {
  it("is all there again after a restart", async () => {
    const first = await start(turso);
    await fill(first);
    await first.mirror.save();
    const before = everything(first.db);
    for (const [table, rows] of Object.entries(before)) expect(rows, table).not.toEqual([]);
    expect(everything(turso.db)).toEqual(before);

    const second = await start(turso);
    expect(everything(second.db)).toEqual(before);
    expect(second.reminders.pushKey()).toEqual(first.reminders.pushKey());
    expect(second.setups.ownerHash(SETUP)).toEqual(new Uint8Array([7, 0, 255]));
  });

  it("follows every kind of change, also those that a deleted row takes along", async () => {
    const server = await start(turso);
    await fill(server);
    await server.mirror.save();
    server.setups.freeSeat(SETUP, 0);
    server.store.setBookmark("there");
    server.reminders.forget(DEVICE.endpoint);
    await server.mirror.save();
    expect(turso.rows("seats")).toMatchObject([{ seat: 1 }]);
    expect(turso.rows("bookmark")).toEqual([{ only: 1, value: "there" }]);
    expect(turso.rows("reminded")).toEqual([]);

    server.setups.remove(SETUP);
    await server.mirror.save();
    for (const table of ["setups", "seats", "attempts"]) expect(turso.rows(table)).toEqual([]);
    expect(everything(turso.db)).toEqual(everything(server.db));
  });

  it("takes rows that swapped places, though our own rules would refuse them halfway", async () => {
    const { setups, mirror } = await start(turso);
    setups.add(SETUP, TERMS, new Uint8Array(32), 5, 500);
    setups.takeSeat(SETUP, 0, "one", "signature", null);
    setups.takeSeat(SETUP, 1, "other", "signature", null);
    await mirror.save();
    setups.freeSeat(SETUP, 0);
    setups.freeSeat(SETUP, 1);
    setups.takeSeat(SETUP, 0, "other", "signature", null);
    setups.takeSeat(SETUP, 1, "one", "signature", null);
    await mirror.save();
    expect(turso.rows("seats")).toMatchObject([{ wallet: "other" }, { wallet: "one" }]);
  });

  it("sends nothing when nothing changed, and a row that changed twice only once", async () => {
    const { store, mirror } = await start(turso);
    const before = turso.batches.length;
    await mirror.save();
    expect(turso.batches).toHaveLength(before);
    store.setBookmark("one");
    store.setBookmark("two");
    await mirror.save();
    await mirror.save();
    expect(turso.batches).toHaveLength(before + 1);
    expect(turso.batches.at(-1)).toHaveLength(2);
  });

  it("never saves what was undone", async () => {
    const { db, store, mirror } = await start(turso);
    const work = () => {
      store.setBookmark("never");
      throw new Error("no");
    };
    expect(() => together(db, work)).toThrow("no");
    await mirror.save();
    expect(turso.rows("bookmark")).toEqual([]);
  });

  it("loads more rows than fit into one reply", async () => {
    const { store, mirror } = await start(turso);
    const many = Array.from({ length: 2_500 }, (_, i) => ({
      id: String(i),
      vault: VAULT,
      question: i % 7,
      kind: "asked" as const,
      signer: null,
      transaction: "t",
      at: i,
      ledger: i,
    }));
    store.addChanges(many);
    await mirror.save();
    const { db } = await start(turso);
    expect(db.prepare("SELECT count(*) AS n FROM changes").get()).toEqual({ n: 2_500 });
    expect(db.prepare("SELECT count(*) AS n FROM unread").get()).toEqual({ n: 7 });
  });
});

describe("saving", () => {
  it("waits for what was changed before it was asked, even while something else is on its way", async () => {
    const { store, mirror } = await start(turso);
    let go = () => {};
    turso.before = () => new Promise<void>((resolve) => (go = resolve));
    store.setBookmark("first");
    const first = mirror.save();
    store.setBookmark("second");
    let done = false;
    const second = mirror.save().then(() => (done = true));
    turso.before = () => {};
    go();
    await first;
    expect(turso.rows("bookmark")).toMatchObject([{ value: "first" }]);
    expect(done).toBe(false);
    await second;
    expect(turso.rows("bookmark")).toMatchObject([{ value: "second" }]);
  });

  it("says so if it fails, and catches up the next time", async () => {
    const { store, mirror } = await start(turso);
    turso.before = () => Promise.reject(new Error("offline"));
    store.setBookmark("here");
    await expect(mirror.save()).rejects.toThrow(Unavailable);
    expect(mirror.replaced).toBe(false);
    turso.before = () => {};
    await mirror.save();
    expect(turso.rows("bookmark")).toMatchObject([{ value: "here" }]);
  });

  it("refuses an earlier try that arrives late, which would bring back old rows", async () => {
    const { store, mirror } = await start(turso);
    let late: readonly Statement[] = [];
    turso.before = (statements) => {
      if (late.length > 0) return;
      late = statements;
      throw new Error("no answer in time");
    };
    store.setBookmark("old");
    await expect(mirror.save()).rejects.toThrow(Unavailable);
    store.setBookmark("new");
    await mirror.save();
    await expect(turso.remote(late)).rejects.toThrow("NOT NULL");
    expect(turso.rows("bookmark")).toMatchObject([{ value: "new" }]);
  });
});

describe("a new server", () => {
  it("takes over, and nothing is accepted from the one before", async () => {
    const old = await start(turso);
    old.store.setBookmark("old");
    await old.mirror.save();
    const next = await start(turso);
    expect(next.store.bookmark()).toBe("old");

    old.store.setBookmark("too late");
    await expect(old.mirror.save()).rejects.toThrow("restarting");
    expect(old.mirror.replaced).toBe(true);
    await expect(old.mirror.save()).rejects.toThrow("restarting");
    next.store.setBookmark("next");
    await next.mirror.save();
    expect(turso.rows("bookmark")).toMatchObject([{ value: "next" }]);
  });

  it("starts the copy over when the tables have changed, but never loses a setup or a device", async () => {
    const old = await start(turso);
    await fill(old);
    await old.mirror.save();
    turso.db.exec("UPDATE lionmouth SET version = 8; CREATE TABLE gone (id TEXT)");
    const { store, setups, reminders } = await start(turso);
    expect(store.readAt(VAULT)).toBeNull();
    expect(setups.find(SETUP, 10)?.seats[1]).toMatchObject({ wallet: "wallet 1" });
    expect(reminders.pushKey()).toEqual(old.reminders.pushKey());
    expect(turso.rows("devices")).toHaveLength(1);
    expect(tablesIn(turso.db)).not.toContain("gone");
  });

  it("finishes the tables if the one before was stopped while making them", async () => {
    turso.before = (statements) => {
      if (statements.some(({ sql }) => sql.includes('"setups"'))) throw new Error("stopped");
    };
    await expect(start(turso)).rejects.toThrow("stopped");
    turso.before = () => {};
    const server = await start(turso);
    await fill(server);
    await server.mirror.save();
    expect(everything(turso.db)).toEqual(everything(server.db));
  });

  it("leaves a database of another program alone", async () => {
    turso.db.exec("CREATE TABLE customers (id TEXT)");
    await expect(start(turso)).rejects.toThrow("another program");
    expect(tablesIn(turso.db)).toEqual(["customers"]);
  });
});
