import { randomUUID } from "node:crypto";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import { Unavailable } from "../errors.ts";
import { KEPT_TABLES, tablesIn, together, VERSION } from "./database.ts";

export interface Statement {
  sql: string;
  args?: SQLInputValue[];
}
type Row = Record<string, SQLInputValue>;

/** A database somewhere else. It does all of the statements or, if any of them fails, none. */
export type Remote = (statements: readonly Statement[]) => Promise<Row[][]>;

/** One of our tables. */
interface Table {
  name: string;
  columns: { name: string; type: string; required: boolean }[];
  key: string[];
}

/** How many rows to ask for at once. */
const PAGE = 1_000;

/**
 * Keeps our database somewhere else, for a server whose disk is wiped whenever it restarts. The server
 * works on its own copy, so reading takes no time. Whatever it changes is written down, sent along soon
 * after, and loaded again at the next start.
 *
 * Each time, everything that changed is sent as one transaction. So what is kept is always what the
 * database was like at some moment, and never half of a change.
 *
 * Only one server may write. A new one takes over, for example when a new version is put online, and
 * from then on nothing is accepted from the one before. Otherwise they would overwrite each other.
 */
export class Mirror {
  readonly #db: DatabaseSync;
  readonly #remote: Remote;
  readonly #tables: readonly Table[];
  /** Tells this server apart from the one before and the next one. */
  readonly #server = randomUUID();
  #turn = 0;
  #sending: Promise<void> | null = null;
  #replaced = false;

  /** Takes over what is kept, and fills an empty database with it. */
  static async open(db: DatabaseSync, remote: Remote): Promise<Mirror> {
    const mirror = new Mirror(db, remote);
    await mirror.#takeOver();
    await mirror.#load();
    mirror.#writeDownChanges();
    return mirror;
  }

  private constructor(db: DatabaseSync, remote: Remote) {
    this.#db = db;
    this.#remote = remote;
    this.#tables = tablesIn(db).map((name) => {
      const columns = db.prepare(`PRAGMA table_info("${name}")`).all();
      const inKey = columns.filter((column) => column["pk"] !== 0);
      inKey.sort((one, other) => Number(one["pk"]) - Number(other["pk"]));
      return {
        name,
        columns: columns.map((column) => ({
          name: String(column["name"]),
          type: String(column["type"]),
          required: column["notnull"] === 1,
        })),
        key: inKey.map((column) => String(column["name"])),
      };
    });
  }

  /** Whether another server has taken over, so that this one can't save anything any more. */
  get replaced(): boolean {
    return this.#replaced;
  }

  /** Resolves once everything that was changed before is kept. */
  async save(): Promise<void> {
    while (this.#sending) await this.#sending.catch(() => {});
    this.#sending = this.#send().finally(() => (this.#sending = null));
    return this.#sending;
  }

  /**
   * Makes the tables there, unless they are there already. They have no rules of their own, because the
   * rows have passed ours. So it never matters in which order they arrive.
   */
  async #takeOver(): Promise<void> {
    const [found] = await this.#remote([
      { sql: "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'" },
    ]);
    const there = new Set(found!.map((row) => String(row["name"])));
    if (there.size > 0 && !there.has("lionmouth")) {
      throw new Error("The Turso database belongs to another program. Make a new one.");
    }
    const [, , , version] = await this.#remote([
      {
        sql: `CREATE TABLE IF NOT EXISTS lionmouth (
          only INTEGER PRIMARY KEY, version INTEGER NOT NULL, server TEXT NOT NULL, turn INTEGER NOT NULL
        ) STRICT`,
      },
      {
        sql: "INSERT INTO lionmouth VALUES (1, 0, ?, 0) ON CONFLICT (only) DO NOTHING",
        args: [this.#server],
      },
      { sql: "UPDATE lionmouth SET server = ?, turn = 0", args: [this.#server] },
      { sql: "SELECT version FROM lionmouth" },
    ]);
    if (version![0]!["version"] === VERSION) return;
    await this.#remote([
      ...[...there]
        .filter((name) => name !== "lionmouth" && !KEPT_TABLES.has(name))
        .map((name) => ({ sql: `DROP TABLE "${name}"` })),
      ...this.#tables.map(({ name, columns, key }) => ({
        sql: `CREATE TABLE IF NOT EXISTS "${name}" (${[
          ...columns.map(({ name, type, required }) =>
            [quoted(name), type, ...(required ? ["NOT NULL"] : [])].join(" "),
          ),
          `PRIMARY KEY (${key.map(quoted).join()})`,
        ].join()}) STRICT`,
      })),
      { sql: "UPDATE lionmouth SET version = ?", args: [VERSION] },
    ]);
  }

  async #load(): Promise<void> {
    const loaded: { sql: string; rows: SQLInputValue[][] }[] = [];
    for (const { name, columns, key } of this.#tables) {
      const all = columns.map((column) => quoted(column.name)).join();
      const by = key.map(quoted).join();
      const rows: Row[] = [];
      for (let page: Row[] | null = null; !page || page.length === PAGE; rows.push(...page)) {
        const last = rows.at(-1);
        [page] = (await this.#remote([
          {
            sql: `SELECT ${all} FROM "${name}" ${last ? `WHERE (${by}) > (${marks(key)})` : ""}
                  ORDER BY ${by} LIMIT ${PAGE}`,
            ...(last && { args: key.map((column) => last[column]!) }),
          },
        ])) as [Row[]];
      }
      loaded.push({
        sql: `INSERT INTO "${name}" (${all}) VALUES (${marks(columns)})`,
        rows: rows.map((row) => columns.map((column) => row[column.name]!)),
      });
    }
    together(this.#db, () => {
      for (const { sql, rows } of loaded) {
        const add = this.#db.prepare(sql);
        for (const row of rows) add.run(...row);
      }
    });
  }

  /** From now on, the database itself notes which rows change, whoever changes them. */
  #writeDownChanges(): void {
    this.#db.exec("CREATE TEMP TABLE unsent (name TEXT NOT NULL, key TEXT NOT NULL) STRICT");
    for (const { name, key } of this.#tables) {
      for (const [event, row] of [
        ["INSERT", "NEW"],
        ["UPDATE", "NEW"],
        ["DELETE", "OLD"],
      ]) {
        const values = key.map((column) => `${row}.${quoted(column)}`).join();
        this.#db.exec(
          `CREATE TEMP TRIGGER "${name} ${event}" AFTER ${event} ON main."${name}" BEGIN
             INSERT INTO unsent (name, key) VALUES ('${name}', json_array(${values}));
           END`,
        );
      }
    }
  }

  async #send(): Promise<void> {
    if (this.#replaced) throw restarting();
    const last = this.#db.prepare("SELECT max(rowid) AS last FROM unsent").get()!["last"];
    if (last === null) return;
    this.#turn += 1;
    try {
      await this.#remote([
        // Fails if another server took over. It also fails for an earlier try that we gave up on and that
        // arrives only now, or that would bring back what the rows said then.
        {
          sql: "UPDATE lionmouth SET turn = iif(server = ?1 AND turn < ?2, ?2, NULL)",
          args: [this.#server, this.#turn],
        },
        ...this.#tables.flatMap((table) => this.#changed(table)),
      ]);
    } catch (error) {
      this.#replaced = await this.#isReplaced();
      if (this.#replaced) throw restarting();
      throw new Unavailable("Lionmouth couldn't save this. Please try again.", { cause: error });
    }
    this.#db.prepare("DELETE FROM unsent WHERE rowid <= ?").run(last!);
  }

  async #isReplaced(): Promise<boolean> {
    try {
      const [kept] = await this.#remote([{ sql: "SELECT server FROM lionmouth" }]);
      return kept![0]!["server"] !== this.#server;
    } catch {
      return false;
    }
  }

  /** What to do there, so that the rows of a table that changed are what they are here. */
  #changed({ name, columns, key }: Table): Statement[] {
    const is = `(${key.map(quoted).join()}) = (${marks(key)})`;
    const find = this.#db.prepare(`SELECT * FROM "${name}" WHERE ${is}`);
    return this.#db
      .prepare("SELECT DISTINCT key FROM unsent WHERE name = ?")
      .all(name)
      .map((unsent) => {
        const args = JSON.parse(String(unsent["key"])) as SQLInputValue[];
        const row = find.get(...args);
        if (!row) return { sql: `DELETE FROM "${name}" WHERE ${is}`, args };
        return {
          sql: `INSERT OR REPLACE INTO "${name}" (${columns.map((column) => quoted(column.name)).join()})
                VALUES (${marks(columns)})`,
          args: columns.map((column) => row[column.name]!),
        };
      });
  }
}

const restarting = (): Unavailable =>
  new Unavailable("Lionmouth is restarting. Please try again in a minute.", {
    cause: new Error("another server has taken over this database"),
  });

const quoted = (name: string): string => `"${name}"`;
const marks = (values: readonly unknown[]): string => values.map(() => "?").join();
