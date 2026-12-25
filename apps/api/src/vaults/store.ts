import type { DatabaseSync } from "node:sqlite";

import {
  type ChangeKind,
  type QuestionStatus,
  type QuestionView,
  type Settings,
  type Status,
  type VaultSummary,
  type VaultView,
  viewAction,
  viewKey,
} from "@lionmouth/shared";

import type { Change } from "../stellar/changes.ts";
import type { QuestionState, VaultStanding, VaultTerms } from "../stellar/reader.ts";
import { together } from "./database.ts";

/** The vault takes an opening for a day after the opening time, and a run for a day after the wait. */
const GRACE = 86_400;
/** Stellar's servers can be a little behind, so only a reading from this long after the end is final. */
const MARGIN = 60;
/** The vault takes no more answers this long before they open. */
export const SEALING_GAP = 30;
/** How many questions a vault's page gets, besides older ones that can still change. */
export const SHOWN = 50;
/** The most vaults in one person's list. */
const LISTED = 500;
/** Vaults nobody has looked at for this long are no longer followed, until someone does. */
const FORGET_AFTER = 7 * 86_400;
/** While something lacks money, this is how often to look for more. Vaults don't announce deposits. */
const LOOK_FOR_MONEY = 60;

/** Not decided when we last looked. */
const OPEN = "status IN ('asked', 'waiting')";
/** Open, and we haven't seen how it ended. It may have been decided just before that. */
const NO_END = `(${OPEN} AND questions.read_at < expires_at + ${MARGIN})`;
/**
 * Whether a wallet took its seat in a vault that was set up here, or asked, answered or stopped
 * something in it. `wallet` is SQL.
 */
export const tookPart = (wallet: string) => `vaults.id IN (
  SELECT vault FROM used WHERE used.wallet = ${wallet}
  UNION
  SELECT setups.vault FROM seats JOIN setups ON setups.id = seats.setup
  WHERE seats.wallet = ${wallet}
)`;
/**
 * Whether a vault belongs to a wallet, which is the first parameter. The wallet must be one of its
 * signers now. But anyone can create a vault that names someone else's wallet, so that isn't enough.
 */
const BELONGS = `(
  EXISTS (SELECT 1 FROM json_each(vaults.terms, '$.signers') WHERE value ->> 'wallet' = ?1)
  AND ${tookPart("?1")}
)`;

/** Everything about a vault but its questions and its money, as the app gets it. */
export type SavedTerms = Omit<VaultView, "id" | "questions" | "assets"> & {
  assets: Omit<VaultView["assets"][number], "balance">[];
};
type SavedQuestion = Omit<
  QuestionView,
  "signedWithBoth" | "problem" | "short" | "history" | "former"
>;

/** What there is to do: open a question that was asked, or act on one that was waiting. */
export type DueStatus = "asked" | "waiting";

export interface DueQuestion {
  vault: string;
  id: number;
  status: DueStatus;
  /** When its wait ends, if it is waiting. */
  waitsUntil: number | null;
  /** The last moment something can still be done. */
  expiresAt: number;
  tries: number;
}

/** What is in the way, for the vault's page. */
export type Trouble = Pick<QuestionView, "problem" | "short">;

/**
 * A local copy of what the vaults say, so the app gets everything in one quick reply.
 *
 * Stellar has all of it as well, so it can be thrown away and read again. Only the times of what
 * happened stay, because Stellar's servers forget those after a week.
 */
export class Store {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** When a vault was last read from Stellar, or null if we don't know it. */
  readAt(vault: string): number | null {
    const row = this.#db.prepare("SELECT read_at FROM vaults WHERE id = ?").get(vault);
    return row ? Number(row["read_at"]) : null;
  }

  visit(vault: string, now: number): void {
    this.#db.prepare("UPDATE vaults SET visited_at = ? WHERE id = ?").run(now, vault);
  }

  /** Its signers, its lists and its rules when we last read it, or null if we don't know it. */
  terms(vault: string): SavedTerms | null {
    const row = this.#db.prepare("SELECT terms FROM vaults WHERE id = ?").get(vault);
    return row ? (JSON.parse(String(row["terms"])) as SavedTerms) : null;
  }

  /** The newest question when we last read a vault. Older ones are here, or can't change any more. */
  seen(vault: string): number {
    const row = this.#db.prepare("SELECT seen FROM vaults WHERE id = ?").get(vault);
    return row ? Number(row["seen"]) : 0;
  }

  /**
   * The questions here that may have changed: those that a vault announced something about, and those
   * that have ended without us seeing how. With `everyOpen`, all that aren't decided.
   */
  outdated(vault: string, now: number, everyOpen: boolean): number[] {
    return this.#db
      .prepare(
        `SELECT question AS id FROM unread WHERE vault = ?1 AND question <= ?2
         UNION
         SELECT id FROM questions
         WHERE vault = ?1 AND ${NO_END} AND (?3 OR expires_at + ${MARGIN} <= ?4)`,
      )
      .all(vault, this.seen(vault), Number(everyOpen), now)
      .map((row) => Number(row["id"]));
  }

  /** Vaults with something to read again. In any order, so that one that fails keeps nobody waiting. */
  vaultsToRead(now: number, limit: number): string[] {
    return this.#db
      .prepare(
        `SELECT vault FROM (
           SELECT vault FROM unread
           UNION
           SELECT vault FROM questions WHERE ${NO_END} AND expires_at + ${MARGIN} <= ?1
           UNION
           SELECT vault FROM questions JOIN vaults ON vaults.id = vault
           WHERE ${OPEN} AND short IS NOT NULL AND expires_at > ?1
             AND vaults.read_at <= ?1 - ${LOOK_FOR_MONEY}
         ) ORDER BY random() LIMIT ?2`,
      )
      .all(now, limit)
      .map((row) => String(row["vault"]));
  }

  /** The questions we never read, because they were over before we met the vault. Newest first. */
  missing(vault: string): number[] {
    const rows = this.#db.prepare("SELECT id FROM questions WHERE vault = ?").all(vault);
    const here = new Set(rows.map((row) => Number(row["id"])));
    const missing: number[] = [];
    for (let id = this.seen(vault); id > 0; id -= 1) if (!here.has(id)) missing.push(id);
    return missing;
  }

  /** Saves questions that were missing. */
  addOlder(vault: string, questions: readonly QuestionState[], now: number): void {
    together(this.#db, () => {
      for (const question of questions) this.#saveQuestion(vault, question, now);
    });
  }

  /** A question changed in this ledger, so an older reading of it won't do. */
  expect(vault: string, question: number, ledger: number): void {
    this.#db
      .prepare(
        `INSERT INTO unread (vault, question, ledger)
         SELECT ?1, ?2, ?3 WHERE NOT EXISTS (
           SELECT 1 FROM questions WHERE vault = ?1 AND id = ?2 AND ledger >= ?3
         )
         ON CONFLICT (vault, question) DO UPDATE SET ledger = max(ledger, excluded.ledger)`,
      )
      .run(vault, question, ledger);
  }

  /** Whether the copy has everything that happened to a vault up to this ledger, as far as we heard. */
  isAsNewAs(vault: string, ledger: number): boolean {
    const row = this.#db
      .prepare(
        `SELECT 1 FROM vaults WHERE id = ?1 AND ledger >= ?2 AND NOT EXISTS (
           SELECT 1 FROM unread WHERE vault = ?1 AND ledger <= ?2
         )`,
      )
      .get(vault, ledger);
    return row !== undefined;
  }

  /**
   * Saves what was read. `questions` must have every one after `seen` that can still change.
   * `lastChange` is the newest question there was when the signers last changed. It only matters for a
   * vault that is new here: after that, we notice every change. Null if nobody knows.
   */
  save(
    vault: string,
    terms: SavedTerms,
    { latest, balances, ledger }: VaultStanding,
    questions: readonly QuestionState[],
    now: number,
    lastChange: number | null = null,
  ): void {
    const held = JSON.stringify(balances.map((balance) => balance?.toString() ?? null));
    together(this.#db, () => {
      const find = this.#db.prepare(
        "SELECT terms, balances, seen, ledger FROM vaults WHERE id = ?",
      );
      const before = find.get(vault);
      this.#db
        .prepare(
          `INSERT INTO vaults
             (id, terms, balances, seen, unsure, ledger, met_at, read_at, visited_at)
           VALUES (?1, ?2, ?3, ?4, ?7, ?5, ?6, ?6, ?6)
           ON CONFLICT (id) DO UPDATE SET
             terms = excluded.terms,
             balances = excluded.balances,
             seen = excluded.seen,
             ledger = excluded.ledger,
             read_at = excluded.read_at
           WHERE excluded.ledger >= vaults.ledger`,
        )
        .run(vault, JSON.stringify(terms), held, latest, ledger, now, lastChange ?? latest);
      for (const question of questions) this.#saveQuestion(vault, question, now);
      const after = find.get(vault);
      if (!before || !after) return;
      if (before["balances"] !== after["balances"]) this.#noticeMoney(vault, now);
      const [old, present] = [before, after].map(
        (row) => JSON.parse(String(row["terms"])) as SavedTerms,
      ) as [SavedTerms, SavedTerms];
      if (sameSigners(old, present)) return;
      const change = { ledger: Number(after["ledger"]), seen: Number(before["seen"]) };
      this.#noticeSigners(vault, old, change);
    });
  }

  /** A vault with its newest questions, and any older one that can still change. */
  view(vault: string, now: number, newest = SHOWN): VaultView | null {
    const row = this.#db
      .prepare("SELECT terms, balances, unsure FROM vaults WHERE id = ?")
      .get(vault);
    if (!row) return null;
    const about = withBalances(row);
    const questions = this.#db
      .prepare(
        `SELECT id, state, problem, short, former FROM questions
         WHERE vault = ?1 AND (${OPEN} AND expires_at > ?2 OR id IN (
           SELECT id FROM questions WHERE vault = ?1 ORDER BY id DESC LIMIT ?3
         )) ORDER BY id DESC`,
      )
      .all(vault, now, newest);
    const history = this.#db.prepare(
      `SELECT kind, signer, transaction_hash, at FROM changes
       WHERE vault = ? AND question = ? ORDER BY id`,
    );
    return {
      id: vault,
      ...about,
      questions: questions.map((found) => {
        const saved = JSON.parse(String(found["state"])) as SavedQuestion;
        const former = parsed<QuestionView["former"]>(found["former"]);
        const isTheirs = saved.id > Number(row["unsure"]);
        // The contract takes no answer from someone with two keys unless both have signed it.
        const signers = former?.signers ?? (isTheirs ? about.signers : []);
        const both = signers.filter(({ key }) => key.quantumSafe !== null);
        const open = saved.status === "asked" || saved.status === "waiting";
        const expired = open && saved.expiresAt <= now;
        return {
          ...saved,
          status: expired ? "expired" : saved.status,
          signedWithBoth: saved.sealedBy.filter((one) => both.some(({ wallet }) => wallet === one)),
          problem: expired ? null : (found["problem"] as string | null),
          short: expired ? null : parsed<QuestionView["short"]>(found["short"]),
          former,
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

  /**
   * The vaults that belong to a wallet, newest first. Those made here are as old as they really are,
   * even after the copy was rebuilt.
   */
  summaries(wallet: string, now: number): VaultSummary[] {
    return this.#db
      .prepare(
        `SELECT vaults.id, vaults.terms, vaults.balances,
           (SELECT count(*) FROM questions
            WHERE questions.vault = vaults.id AND status = 'asked'
              AND questions.state ->> 'opensAt' > ?2 + ${SEALING_GAP}
              AND NOT EXISTS (
                SELECT 1 FROM json_each(questions.state, '$.sealedBy') WHERE value = ?1
              )) AS to_sign,
           (SELECT count(*) FROM questions
            WHERE questions.vault = vaults.id AND status = 'waiting' AND expires_at > ?2) AS waiting
         FROM vaults LEFT JOIN setups ON setups.vault = vaults.id
         WHERE ${BELONGS}
         ORDER BY coalesce(setups.vault_at, vaults.met_at) DESC, vaults.id LIMIT ?3`,
      )
      .all(wallet, now, LISTED)
      .map((row) => {
        const { name, needed, signers, assets } = withBalances(row);
        return {
          id: String(row["id"]),
          name,
          needed,
          signers: signers.map(({ name, wallet }) => ({ name, wallet })),
          assets,
          toSign: Number(row["to_sign"]),
          waiting: Number(row["waiting"]),
        };
      });
  }

  /** The vaults of a wallet that were last read before `time`, the longest ago first. */
  stale(wallet: string, time: number, limit: number): string[] {
    return this.#db
      .prepare(
        `SELECT id FROM vaults WHERE ${BELONGS} AND read_at < ?2
         ORDER BY read_at LIMIT ?3`,
      )
      .all(wallet, time, limit)
      .map((row) => String(row["id"]));
  }

  /**
   * Questions whose time has come to be looked at, but at most `each` per vault, so that no vault can
   * keep the others waiting. Those that nobody answered come last, because nothing depends on them.
   */
  due(status: DueStatus, now: number, each: number, limit: number): DueQuestion[] {
    return this.#db
      .prepare(
        `SELECT *, state ->> 'waitsUntil' AS waits_until FROM (
           SELECT *, json_array_length(state, '$.sealedBy') = 0 AS unanswered,
             row_number() OVER (PARTITION BY vault ORDER BY next_try, id) AS turn
           FROM questions WHERE status = ?1 AND next_try <= ?2 AND expires_at > ?2
         ) WHERE turn <= ?3 ORDER BY unanswered, turn, next_try LIMIT ?4`,
      )
      .all(status, now, each, limit)
      .map((row) => ({
        vault: String(row["vault"]),
        id: Number(row["id"]),
        status,
        waitsUntil: row["waits_until"] as number | null,
        expiresAt: Number(row["expires_at"]),
        tries: Number(row["tries"]),
      }));
  }

  /** Something went wrong. Without a new problem, the last one still stands. */
  tryAgain(question: DueQuestion, at: number, { problem, short }: Trouble): void {
    this.#db
      .prepare(
        `UPDATE questions SET next_try = ?1, tries = tries + 1, problem = coalesce(?2, problem),
           short = iif(?2 IS NULL, short, ?3)
         WHERE vault = ?4 AND id = ?5 AND status = ?6`,
      )
      .run(at, problem, short && JSON.stringify(short), ...keyOf(question));
  }

  /** There is nothing to do before `at`. */
  lookAgain(question: DueQuestion, at: number, { problem, short }: Trouble): void {
    this.#db
      .prepare(
        `UPDATE questions SET next_try = ?, tries = 0, problem = ?, short = ?
         WHERE vault = ? AND id = ? AND status = ?`,
      )
      .run(at, problem, short && JSON.stringify(short), ...keyOf(question));
  }

  /**
   * Vaults someone has looked at lately or wants to be reminded of, or that have a question whose end we
   * haven't seen.
   */
  followed(now: number): string[] {
    return this.#db
      .prepare(
        `SELECT id FROM vaults WHERE visited_at > ? OR EXISTS (
           SELECT 1 FROM questions WHERE vault = vaults.id AND ${NO_END}
         ) OR EXISTS (
           SELECT 1 FROM json_each(vaults.terms, '$.signers') AS signer
           JOIN devices ON devices.wallet = signer.value ->> 'wallet'
           WHERE ${tookPart("devices.wallet")}
         ) ORDER BY id`,
      )
      .all(now - FORGET_AFTER)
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
    together(this.#db, () => {
      for (const c of changes) {
        add.run(c.id, c.vault, c.question, c.kind, c.signer, c.transaction, c.at);
        this.expect(c.vault, c.question, c.ledger);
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

  #saveQuestion(vault: string, state: QuestionState, now: number): void {
    const { question, seals, ledger } = state;
    const opensAt = Number(question.opens_at);
    // Sealed answers are deleted in the end, but opened ones stay in the question.
    const sealedBy = new Set([...seals.keys(), ...question.answers.map((a) => a.signer)]);
    const { status } = question;
    const waitsUntil = status.tag === "Waiting" ? Number(status.values[1]) : null;
    const saved: SavedQuestion = {
      id: question.id,
      label: question.label,
      askedBy: question.asked_by,
      opensAt,
      expiresAt: (waitsUntil ?? opensAt) + GRACE,
      status: STATUS[status.tag],
      sealedBy: [...sealedBy],
      answers: question.answers.map(({ signer, action }) => ({
        signer,
        action: viewAction(action),
      })),
      action:
        status.tag === "Done" || status.tag === "Waiting" || status.tag === "Stopped"
          ? viewAction(status.values[0])
          : null,
      waitsUntil,
      stoppedBy: stopperOf(status),
    };
    const use = this.#db.prepare("INSERT OR IGNORE INTO used (wallet, vault) VALUES (?, ?)");
    for (const wallet of new Set([saved.askedBy, ...sealedBy, saved.stoppedBy])) {
      if (wallet) use.run(wallet, vault);
    }
    // An answer that was left out can be added during the wait, so there is no time to lose.
    const complete = question.answers.length === sealedBy.size;
    const nextTry = waitsUntil !== null && complete ? waitsUntil : opensAt;
    // When a question moves on, what stood in its way before says nothing about what comes next.
    this.#db
      .prepare(
        `INSERT INTO questions (vault, id, state, status, ledger, read_at, expires_at, next_try)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (vault, id) DO UPDATE SET
           state = excluded.state,
           status = excluded.status,
           ledger = excluded.ledger,
           read_at = excluded.read_at,
           expires_at = excluded.expires_at,
           next_try = iif(status = excluded.status, next_try, excluded.next_try),
           tries = iif(status = excluded.status, tries, 0),
           problem = iif(status = excluded.status, problem, NULL),
           short = iif(status = excluded.status, short, NULL),
           former = iif(excluded.status IN ('asked', 'waiting'), NULL, former)
         WHERE excluded.ledger >= questions.ledger`,
      )
      .run(
        vault,
        saved.id,
        JSON.stringify(saved),
        saved.status,
        ledger,
        now,
        saved.expiresAt,
        nextTry,
      );
    this.#db
      .prepare("DELETE FROM unread WHERE vault = ? AND question = ? AND ledger <= ?")
      .run(vault, saved.id, ledger);
  }

  /** New money may be all that was missing, so whatever failed is tried at once. */
  #noticeMoney(vault: string, now: number): void {
    this.#db
      .prepare("UPDATE questions SET next_try = min(next_try, ?) WHERE vault = ? AND tries > 0")
      .run(now, vault);
  }

  /**
   * Notes down who the signers were for every question that was theirs: those we had seen, and those up
   * to the change itself. The change also called off every open one, so an earlier reading of those
   * won't do. One that is still open afterwards was asked by the new signers.
   */
  #noticeSigners(vault: string, old: SavedTerms, at: { ledger: number; seen: number }): void {
    const { ledger, seen } = at;
    const { signers, needed } = old;
    const former: QuestionView["former"] = { signers, needed };
    this.#db
      .prepare(
        `UPDATE questions SET former = ?2
         WHERE vault = ?1 AND former IS NULL AND NOT (${OPEN} AND ledger >= ?3) AND (
           status = 'called-off' OR id <= max(?4, (
             SELECT coalesce(max(id), 0) FROM questions WHERE vault = ?1 AND status = 'done'
               AND state ->> '$.action.change' IN ('add-signer', 'remove-signer', 'replace-signer')
           ))
         )`,
      )
      .run(vault, JSON.stringify(former), ledger, seen);
    const open = this.#db
      .prepare(`SELECT id FROM questions WHERE vault = ? AND ${NO_END}`)
      .all(vault);
    for (const row of open) this.expect(vault, Number(row["id"]), ledger);
  }
}

/** Puts a vault's terms into the words the app gets. */
export function savedTerms({ settings, payees }: VaultTerms): SavedTerms {
  const { name, signers, rules, assets, contracts }: Settings = settings;
  return {
    name,
    signers: signers.map(({ name, wallet, key }) => ({
      name,
      wallet,
      key: viewKey(key),
    })),
    needed: rules.needed,
    wait: Number(rules.wait),
    assets: assets.map(({ code, token, decimals }) => ({ code, token, decimals })),
    payees: payees.map(({ name, wallet }) => ({ name, wallet })),
    contracts: contracts.map(({ name, address }) => ({ name, address })),
  };
}

/** Whether two readings of a vault have the same signers, with the same keys. */
export function sameSigners(one: SavedTerms, other: SavedTerms): boolean {
  return JSON.stringify(one.signers) === JSON.stringify(other.signers);
}

const parsed = <T>(column: unknown): T | null =>
  column === null ? null : (JSON.parse(String(column)) as T);

function withBalances(row: Record<string, unknown>): Omit<VaultView, "id" | "questions"> {
  const terms = JSON.parse(String(row["terms"])) as SavedTerms;
  const balances = JSON.parse(String(row["balances"])) as (string | null)[];
  return {
    ...terms,
    assets: terms.assets.map((asset, i) => ({ ...asset, balance: balances[i] ?? null })),
  };
}

function keyOf({ vault, id, status }: DueQuestion): [string, number, DueStatus] {
  return [vault, id, status];
}

const STATUS = {
  Asked: "asked",
  Waiting: "waiting",
  Done: "done",
  NoMatch: "no-match",
  Stopped: "stopped",
  // Nothing was decided yet, so there is nothing to show. To its signers it was stopped all the same.
  Abandoned: "stopped",
  CalledOff: "called-off",
} as const satisfies Record<Status["tag"], QuestionStatus>;

function stopperOf(status: Status): string | null {
  if (status.tag === "Stopped") return status.values[1];
  return status.tag === "Abandoned" ? status.values[0] : null;
}
