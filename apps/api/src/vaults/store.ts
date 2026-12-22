import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  Action,
  ChangeKind,
  Payment,
  PaymentView,
  QuestionStatus,
  QuestionView,
  VaultView,
} from "@lionmouth/shared";

import type { Change } from "../stellar/changes.ts";
import type { QuestionState, VaultState } from "../stellar/reader.ts";

/** Raise this when the tables change. The old copy is then thrown away and rebuilt. */
const VERSION = 1;
/** Marks the file as ours ("LION"), so we never clear a database that belongs to something else. */
const APPLICATION = 0x4c494f4e;
const TABLES = `
  CREATE TABLE vaults (
    id TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    read_at INTEGER NOT NULL,
    visited_at INTEGER NOT NULL,
    has_history INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE questions (
    vault TEXT NOT NULL REFERENCES vaults (id),
    id INTEGER NOT NULL,
    state TEXT NOT NULL,
    status TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    next_try INTEGER NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0,
    problem TEXT,
    PRIMARY KEY (vault, id)
  ) STRICT;
  CREATE INDEX due ON questions (status, next_try);
  CREATE TABLE changes (
    id TEXT PRIMARY KEY,
    vault TEXT NOT NULL,
    question INTEGER NOT NULL,
    kind TEXT NOT NULL,
    signer TEXT,
    transaction_hash TEXT NOT NULL,
    at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX history ON changes (vault, question, id);
  CREATE TABLE bookmark (only INTEGER PRIMARY KEY CHECK (only = 1), value TEXT NOT NULL) STRICT;
`;

/** The contract gives everyone a day after the wait to open a question by hand. */
const GRACE = 86_400;
export const SHOWN = 50;
/** Vaults nobody has looked at for this long are no longer followed, until someone does. */
const FORGET_AFTER = 7 * 86_400;

type SavedVault = Omit<VaultView, "id" | "questions">;
type SavedQuestion = Omit<QuestionView, "problem" | "history">;

export interface DueQuestion {
  vault: string;
  id: number;
  tries: number;
}

/**
 * A local copy of what the vaults say, so the app gets everything in one quick reply.
 *
 * Nothing here is the only copy of anything. Delete the file and it is rebuilt from Stellar.
 */
export class Store {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#prepareTables(path);
    this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
  }

  close(): void {
    this.#db.close();
  }

  /** When a vault was last read from Stellar, or null if we don't know it. */
  readAt(vault: string): number | null {
    const row = this.#db.prepare("SELECT read_at FROM vaults WHERE id = ?").get(vault);
    return row ? Number(row["read_at"]) : null;
  }

  visit(vault: string, now: number): void {
    this.#db.prepare("UPDATE vaults SET visited_at = ? WHERE id = ?").run(now, vault);
  }

  /** The questions between `first` and `latest` that we don't have, or that can still change. */
  unsettled(vault: string, first: number, latest: number, now: number): number[] {
    const settled = this.#db
      .prepare(
        `SELECT id FROM questions
         WHERE vault = ? AND (status IN ('paid', 'no-match') OR (status = 'asked' AND expires_at <= ?))`,
      )
      .all(vault, now);
    const done = new Set(settled.map((row) => Number(row["id"])));
    const all = Array.from({ length: Math.max(0, latest - first + 1) }, (_, i) => first + i);
    return all.filter((id) => !done.has(id));
  }

  save(vault: string, state: VaultState, questions: readonly QuestionState[], now: number): void {
    const { settings, payees, balances } = state;
    const saved: SavedVault = {
      signers: settings.signers.map(({ name, wallet, key }) => ({
        name,
        wallet,
        key: Buffer.from(key).toString("hex"),
      })),
      needed: settings.rules.needed,
      wait: Number(settings.rules.wait),
      assets: settings.assets.map(({ code, token, decimals }, i) => ({
        code,
        token,
        decimals,
        balance: balances[i]?.toString() ?? null,
      })),
      payees: payees.map(({ name, wallet }) => ({ name, wallet })),
    };
    this.#together(() => {
      this.#db
        .prepare(
          `INSERT INTO vaults (id, state, read_at, visited_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET state = excluded.state, read_at = excluded.read_at`,
        )
        .run(vault, JSON.stringify(saved), now, now);
      for (const question of questions) this.#saveQuestion(vault, question, saved.wait);
    });
  }

  view(vault: string, now: number): VaultView | null {
    const row = this.#db.prepare("SELECT state FROM vaults WHERE id = ?").get(vault);
    if (!row) return null;
    const questions = this.#db
      .prepare("SELECT id, state, problem FROM questions WHERE vault = ? ORDER BY id DESC LIMIT ?")
      .all(vault, SHOWN);
    const history = this.#db.prepare(
      `SELECT kind, signer, transaction_hash, at FROM changes
       WHERE vault = ? AND question = ? ORDER BY id`,
    );
    return {
      id: vault,
      ...(JSON.parse(String(row["state"])) as SavedVault),
      questions: questions.map((row) => {
        const saved = JSON.parse(String(row["state"])) as SavedQuestion;
        const expired = saved.status === "asked" && saved.expiresAt <= now;
        return {
          ...saved,
          status: expired ? "expired" : saved.status,
          problem: saved.status === "asked" && !expired ? (row["problem"] as string | null) : null,
          history: history.all(vault, saved.id).map((change) => ({
            kind: change["kind"] as ChangeKind,
            signer: change["signer"] as string | null,
            transaction: String(change["transaction_hash"]),
            at: Number(change["at"]),
          })),
        };
      }),
    };
  }

  /** Questions whose time has come and that still need opening, the longest overdue first. */
  due(now: number, limit: number): DueQuestion[] {
    return this.#db
      .prepare(
        `SELECT vault, id, tries FROM questions
         WHERE status = 'asked' AND next_try <= ? AND expires_at > ? ORDER BY next_try LIMIT ?`,
      )
      .all(now, now, limit)
      .map((row) => ({
        vault: String(row["vault"]),
        id: Number(row["id"]),
        tries: Number(row["tries"]),
      }));
  }

  tryAgain(question: DueQuestion, at: number, problem: string | null): void {
    this.#db
      .prepare(
        `UPDATE questions SET next_try = ?, tries = tries + 1, problem = ? WHERE vault = ? AND id = ?`,
      )
      .run(at, problem, question.vault, question.id);
  }

  /** Vaults someone has looked at lately, or that have a question still to be decided. */
  followed(now: number): string[] {
    return this.#db
      .prepare(
        `SELECT id FROM vaults WHERE visited_at > ?1 OR EXISTS (
           SELECT 1 FROM questions
           WHERE vault = vaults.id AND status IN ('asked', 'waiting') AND expires_at > ?2
         ) ORDER BY id`,
      )
      .all(now - FORGET_AFTER, now)
      .map((row) => String(row["id"]));
  }

  withoutHistory(): string[] {
    const rows = this.#db.prepare("SELECT id FROM vaults WHERE has_history = 0").all();
    return rows.map((row) => String(row["id"]));
  }

  gotHistory(vault: string): void {
    this.#db.prepare("UPDATE vaults SET has_history = 1 WHERE id = ?").run(vault);
  }

  /** Saving the same change twice does nothing. */
  addChanges(changes: readonly Change[]): void {
    const add = this.#db.prepare(
      `INSERT INTO changes (id, vault, question, kind, signer, transaction_hash, at)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
    );
    this.#together(() => {
      for (const c of changes) {
        add.run(c.id, c.vault, c.question, c.kind, c.signer, c.transaction, c.at);
      }
    });
  }

  bookmark(): string | null {
    const row = this.#db.prepare("SELECT value FROM bookmark").get();
    return row ? String(row["value"]) : null;
  }

  setBookmark(value: string): void {
    this.#db
      .prepare(
        `INSERT INTO bookmark (only, value) VALUES (1, ?)
         ON CONFLICT (only) DO UPDATE SET value = excluded.value`,
      )
      .run(value);
  }

  #saveQuestion(vault: string, { question, seals }: QuestionState, wait: number): void {
    const opensAt = Number(question.opens_at);
    // Sealed answers are deleted in the end, but opened ones stay in the question.
    const sealedBy = new Set([...seals.keys(), ...question.answers.map((a) => a.signer)]);
    const { status } = question;
    const saved: SavedQuestion = {
      id: question.id,
      label: question.label,
      askedBy: question.asked_by,
      opensAt,
      expiresAt: opensAt + wait + GRACE,
      status: STATUS[status.tag],
      sealedBy: [...sealedBy],
      answers: question.answers.map(({ signer, action }) => ({
        signer,
        payment: paymentOf(action),
      })),
      payment:
        status.tag === "Paid"
          ? paymentView(status.values[0])
          : status.tag === "Waiting"
            ? paymentOf(status.values[0])
            : null,
      waitsUntil: status.tag === "Waiting" ? Number(status.values[1]) : null,
    };
    // Stellar's servers can be a few seconds behind each other, so a later reading can be older. A
    // question only ever moves forward, so a reading that would move it back is ignored.
    this.#db
      .prepare(
        `INSERT INTO questions (vault, id, state, status, expires_at, next_try)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (vault, id) DO UPDATE SET state = excluded.state, status = excluded.status
         WHERE questions.status = 'asked'
           OR (questions.status = 'waiting' AND excluded.status != 'asked')`,
      )
      .run(vault, saved.id, JSON.stringify(saved), saved.status, saved.expiresAt, opensAt);
  }

  #together(work: () => void): void {
    this.#db.exec("BEGIN");
    try {
      work();
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  #prepareTables(path: string): void {
    const read = (name: string) => Number(this.#db.prepare(`PRAGMA ${name}`).get()?.[name]);
    const tables = this.#db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((row) => String(row["name"]));
    if (tables.length > 0 && read("application_id") !== APPLICATION) {
      this.#db.close();
      throw new Error(`${path} belongs to another program. Set DATABASE to a different file.`);
    }
    if (tables.length > 0 && read("user_version") === VERSION) return;
    this.#db.exec("PRAGMA foreign_keys = OFF");
    this.#together(() => {
      for (const table of tables) this.#db.exec(`DROP TABLE "${table}"`);
      this.#db.exec(TABLES);
      this.#db.exec(`PRAGMA application_id = ${APPLICATION}; PRAGMA user_version = ${VERSION};`);
    });
    this.#db.exec("PRAGMA foreign_keys = ON");
  }
}

const STATUS = {
  Asked: "asked",
  Waiting: "waiting",
  Paid: "paid",
  NoMatch: "no-match",
} as const satisfies Record<string, QuestionStatus>;

function paymentOf(action: Action): PaymentView {
  return paymentView(action.values[0]);
}

function paymentView({ payee, asset, amount }: Payment): PaymentView {
  return { payee, asset, amount: amount.toString() };
}
