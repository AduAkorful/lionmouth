import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ReminderStore } from "../src/reminders/reminder-store.ts";
import { SetupStore } from "../src/setups/setup-store.ts";
import { openDatabase, together } from "../src/vaults/database.ts";
import { savedTerms, Store } from "../src/vaults/store.ts";
import { FakeStellar, VAULT } from "./stellar.ts";

let folder: string;
let path: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "lionmouth-"));
  path = join(folder, "deeper", "copy.db");
});
afterEach(() => rmSync(folder, { recursive: true }));

const TERMS = {
  name: "Studio money",
  signers: ["Ama", "Kofi", "Esi"].map((name) => ({ name, wallet: null })),
  needed: 2,
  wait: 60,
  assets: ["XLM"],
  payees: [{ name: "Acme", wallet: VAULT }],
  contracts: [],
};
const SETUP = "0f".repeat(16);

async function aVault() {
  const stellar = new FakeStellar();
  return [savedTerms(await stellar.terms()), await stellar.standing(VAULT, [])] as const;
}

/** Opens the database, does something with it, and closes it again. */
async function using<T>(
  work: (store: Store, setups: SetupStore, reminders: ReminderStore) => T,
): Promise<Awaited<T>> {
  const database = openDatabase(path);
  try {
    return await work(new Store(database), new SetupStore(database), new ReminderStore(database));
  } finally {
    database.close();
  }
}

describe("the database", () => {
  it("keeps its copy between starts", async () => {
    const [terms, standing] = await aVault();
    await using((store) => store.save(VAULT, terms, standing, [], 10));
    expect(await using((store) => store.readAt(VAULT))).toBe(10);
  });

  it("starts its copy over when the tables have changed, but never loses what only it has", async () => {
    const [terms, standing] = await aVault();
    const device = { endpoint: "https://push.example/1", p256dh: "p", auth: "a" };
    const asked = { id: "1", vault: VAULT, question: 1, kind: "asked", signer: "G" } as const;
    const key = await using((store, setups, reminders) => {
      store.save(VAULT, terms, standing, [], 10);
      store.addChanges([{ ...asked, transaction: "tx", ledger: 5, at: 9 }]);
      reminders.add("G", device, 10);
      setups.add(SETUP, TERMS, new Uint8Array(32), 10, 100);
      setups.takeSeat(SETUP, 1, "G", "00", "ab");
      setups.addAttempt(SETUP, { vault: "C", until: 40 });
      return reminders.pushKey();
    });
    const file = new DatabaseSync(path);
    file.exec("PRAGMA user_version = 99");
    file.close();
    await using((store, setups, reminders) => {
      // With another key, every browser would refuse to hear from us again.
      expect(reminders.pushKey()).toEqual(key);
      expect(store.readAt(VAULT)).toBeNull();
      expect(setups.find(SETUP, 20)?.terms).toEqual(TERMS);
      expect(setups.find(SETUP, 20)?.seats[1]).toMatchObject({
        name: "Kofi",
        wallet: "G",
        quantumSafe: "ab",
      });
      expect(setups.attempts(SETUP)).toEqual([{ vault: "C", until: 40 }]);
    });
    const again = new DatabaseSync(path);
    expect(again.prepare("SELECT wallet, endpoint FROM devices").all()).toEqual([
      { wallet: "G", endpoint: device.endpoint },
    ]);
    // Stellar's servers forget this after a week, and a team has to keep it for years.
    expect(again.prepare("SELECT question, kind, at FROM changes").all()).toEqual([
      { question: 1, kind: "asked", at: 9 },
    ]);
    again.close();
  });

  it("says so when the disk is full, and saves nothing", () => {
    const database = openDatabase(path);
    const setups = new SetupStore(database);
    setups.add(SETUP, TERMS, new Uint8Array(32), 10, 100);
    const { page_count: pages } = database.prepare("PRAGMA page_count").get()!;
    database.exec(`PRAGMA max_page_count = ${String(pages)}`);
    const fill = () =>
      together(database, () => {
        setups.remove(SETUP);
        database.prepare("INSERT INTO bookmark VALUES (1, ?)").run("x".repeat(100_000));
      });
    expect(fill).toThrow("full");
    expect(setups.find(SETUP, 20)?.terms).toEqual(TERMS);
    database.close();
  });

  it("never touches a database that belongs to something else", () => {
    path = join(folder, "other.db");
    const other = new DatabaseSync(path);
    other.exec("CREATE TABLE photos (name TEXT); INSERT INTO photos VALUES ('cat')");
    other.close();
    expect(() => openDatabase(path)).toThrow("another program");
    const after = new DatabaseSync(path);
    expect(after.prepare("SELECT name FROM photos").all()).toHaveLength(1);
    after.close();
  });
});
