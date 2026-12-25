import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Raise this when the copy's tables change, or the rules for what may be in them, such as the code
 * that vaults have to run. The old copy is then thrown away and rebuilt.
 */
export const VERSION = 11;
/** Marks the file as ours ("LION"), so we never clear a database that belongs to something else. */
const APPLICATION = 0x4c494f4e;

/**
 * What the vaults say. All of it can be read from Stellar again.
 *
 * `ledger` is the ledger a row was read from. `seen` is the newest question when the vault was last
 * read. `unread` holds the questions that changed in a ledger we haven't read yet. `former` is who
 * could answer a question, if that isn't who the signers are now. Stellar can't tell that afterwards.
 * `unsure` is the newest question that may have had other signers without us noticing, because it was
 * asked before we first read the vault.
 */
const COPY = `
  CREATE TABLE vaults (
    id TEXT PRIMARY KEY,
    terms TEXT NOT NULL,
    balances TEXT NOT NULL,
    seen INTEGER NOT NULL,
    unsure INTEGER NOT NULL,
    ledger INTEGER NOT NULL,
    met_at INTEGER NOT NULL,
    read_at INTEGER NOT NULL,
    visited_at INTEGER NOT NULL,
    has_history INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE used (
    wallet TEXT NOT NULL,
    vault TEXT NOT NULL REFERENCES vaults (id),
    PRIMARY KEY (wallet, vault)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE questions (
    vault TEXT NOT NULL REFERENCES vaults (id),
    id INTEGER NOT NULL,
    state TEXT NOT NULL,
    status TEXT NOT NULL,
    ledger INTEGER NOT NULL,
    read_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    next_try INTEGER NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0,
    problem TEXT,
    short TEXT,
    former TEXT,
    PRIMARY KEY (vault, id)
  ) STRICT;
  CREATE INDEX due ON questions (status, next_try);
  CREATE INDEX standing ON questions (vault, status);
  CREATE TABLE unread (
    vault TEXT NOT NULL,
    question INTEGER NOT NULL,
    ledger INTEGER NOT NULL,
    PRIMARY KEY (vault, question)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE bookmark (only INTEGER PRIMARY KEY CHECK (only = 1), value TEXT NOT NULL) STRICT;
`;

/**
 * Vaults that are being set up, and the devices of signers who want to be reminded. They exist nowhere
 * else, so these tables are never thrown away. To change one, alter it and keep its rows. If a server
 * keeps its database in Turso (see `mirror.ts`), alter it there too.
 *
 * `changes` is what happened to each question, and when. Stellar's servers forget that after a week,
 * but a team has to keep its records for years.
 *
 * `push_key` is the private key that browsers know this server by.
 */
const KEPT = `
  CREATE TABLE IF NOT EXISTS setups (
    id TEXT PRIMARY KEY,
    terms TEXT NOT NULL,
    owner_hash BLOB NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    vault TEXT UNIQUE,
    vault_at INTEGER
  ) STRICT;
  CREATE TABLE IF NOT EXISTS seats (
    setup TEXT NOT NULL REFERENCES setups (id) ON DELETE CASCADE,
    seat INTEGER NOT NULL,
    wallet TEXT NOT NULL,
    signature TEXT NOT NULL,
    quantum_safe TEXT,
    PRIMARY KEY (setup, seat),
    UNIQUE (setup, wallet)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS seats_of ON seats (wallet);
  CREATE TABLE IF NOT EXISTS attempts (
    vault TEXT PRIMARY KEY,
    setup TEXT NOT NULL REFERENCES setups (id) ON DELETE CASCADE,
    until INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS devices (
    id INTEGER PRIMARY KEY,
    wallet TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    seen_at INTEGER NOT NULL,
    next_try INTEGER NOT NULL DEFAULT 0,
    tries INTEGER NOT NULL DEFAULT 0,
    UNIQUE (wallet, endpoint)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS wallets_on ON devices (endpoint);
  CREATE TABLE IF NOT EXISTS reminded (
    device INTEGER NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    vault TEXT NOT NULL,
    question INTEGER NOT NULL,
    moment TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (device, vault, question, moment)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS changes (
    id TEXT PRIMARY KEY,
    vault TEXT NOT NULL,
    question INTEGER NOT NULL,
    kind TEXT NOT NULL,
    signer TEXT,
    transaction_hash TEXT NOT NULL,
    at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS history ON changes (vault, question, id);
  CREATE TABLE IF NOT EXISTS push_key (
    only INTEGER PRIMARY KEY CHECK (only = 1),
    value BLOB NOT NULL
  ) STRICT;
`;
export const KEPT_TABLES: ReadonlySet<string> = new Set([
  "setups",
  "seats",
  "attempts",
  "devices",
  "reminded",
  "changes",
  "push_key",
]);

/** Opens our database, or makes a new one. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  const read = (name: string) => Number(db.prepare(`PRAGMA ${name}`).get()?.[name]);
  const tables = tablesIn(db);
  if (tables.length > 0 && read("application_id") !== APPLICATION) {
    db.close();
    throw new Error(`${path} belongs to another program. Set DATABASE to a different file.`);
  }
  if (tables.length === 0 || read("user_version") !== VERSION) {
    db.exec("PRAGMA foreign_keys = OFF");
    together(db, () => {
      for (const table of tables) {
        if (!KEPT_TABLES.has(table)) db.exec(`DROP TABLE "${table}"`);
      }
      db.exec(COPY + KEPT);
      db.exec(`PRAGMA application_id = ${APPLICATION}; PRAGMA user_version = ${VERSION};`);
    });
    db.exec("PRAGMA foreign_keys = ON");
  }
  // FULL, because setups exist nowhere else: what is saved must survive a power cut too.
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
  return db;
}

/** The names of the tables, with each one after those it refers to. */
export function tablesIn(db: DatabaseSync): string[] {
  return db
    .prepare(
      `SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY rowid`,
    )
    .all()
    .map((row) => String(row["name"]));
}

/** Does all of the work or, if any of it fails, none. */
export function together(db: DatabaseSync, work: () => void): void {
  db.exec("BEGIN");
  try {
    work();
    db.exec("COMMIT");
  } catch (error) {
    // A full disk makes SQLite undo it by itself, and then a second time would hide the reason.
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
