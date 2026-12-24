import type { DatabaseSync } from "node:sqlite";

import type { DeviceView, Moment } from "@lionmouth/shared";

import { together } from "../vaults/database.ts";
import { SEALING_GAP, tookPart } from "../vaults/store.ts";
import { newPushKey } from "./push.ts";

/** How long before the answers open someone hears that theirs is missing. All times are in seconds. */
const AHEAD = 3_600;
/** Nobody hears about the same request again within this long, unless they could stop it. */
const QUIET = 1_800;
/**
 * With less time left than this, a reminder comes too late to do anything. Stopping takes two clicks,
 * and the shortest wait is a minute. An answer has to be worked out first.
 */
const LEAST = { stop: 15, answer: 60 };
/** The most devices for one wallet. Another one takes the place of the one that was away longest. */
const DEVICES = 10;
/** A question can ask for a reminder for this long: two weeks of notice, two of waiting, and a day. */
const LONGEST_LIFE = 30 * 86_400;
/** A device that fails this often in a row is forgotten. */
const GIVE_UP = 50;
const [FIRST_PAUSE, LONGEST_PAUSE] = [30, 600];

/** One reminder, for one device. */
export interface DueReminder {
  /** The row of the device and its wallet. */
  device: number;
  at: DeviceView;
  moment: Moment;
  vault: string;
  name: string;
  question: number;
  label: string;
  /** They asked for it themselves, so they know. */
  own: boolean;
  opensAt: number;
  /** After this there is nothing left to answer or to stop. */
  until: number;
}

/** Which devices belong to which signers, and what they have been told. This exists nowhere else. */
export class ReminderStore {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** The key all devices know us by. It is made once. */
  pushKey(): Uint8Array {
    const find = this.#db.prepare("SELECT value FROM push_key");
    if (!find.get()) {
      this.#db.prepare("INSERT INTO push_key (only, value) VALUES (1, ?)").run(newPushKey());
    }
    return find.get()!["value"] as Uint8Array;
  }

  /** From now on this device hears about what happens next. What is already going on, it can see. */
  add(wallet: string, { endpoint, p256dh, auth }: DeviceView, now: number): void {
    together(this.#db, () => {
      const isNew = !this.#db
        .prepare("SELECT 1 FROM devices WHERE wallet = ? AND endpoint = ?")
        .get(wallet, endpoint);
      this.#db
        .prepare(
          `INSERT INTO devices (wallet, endpoint, p256dh, auth, seen_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (wallet, endpoint) DO UPDATE SET
             p256dh = excluded.p256dh, auth = excluded.auth, seen_at = excluded.seen_at,
             tries = 0, next_try = 0`,
        )
        .run(wallet, endpoint, p256dh, auth, now);
      if (!isNew) return;
      this.#db
        .prepare(
          `INSERT INTO reminded (device, vault, question, moment, at)
           SELECT devices.id, questions.vault, questions.id, questions.status, ?3
           FROM devices JOIN questions JOIN vaults ON vaults.id = questions.vault
           WHERE devices.wallet = ?1 AND endpoint = ?2 AND questions.status IN ('asked', 'waiting')
             AND ${tookPart("devices.wallet")}`,
        )
        .run(wallet, endpoint, now);
      this.#db
        .prepare(
          `DELETE FROM devices WHERE wallet = ?1 AND id NOT IN (
             SELECT id FROM devices WHERE wallet = ?1 ORDER BY seen_at DESC, id DESC LIMIT ${DEVICES}
           )`,
        )
        .run(wallet);
    });
  }

  remove(wallet: string, endpoint: string): void {
    this.#db.prepare("DELETE FROM devices WHERE wallet = ? AND endpoint = ?").run(wallet, endpoint);
  }

  /** The device is gone, for all of its wallets. */
  forget(endpoint: string): void {
    this.#db.prepare("DELETE FROM devices WHERE endpoint = ?").run(endpoint);
  }

  /**
   * What to tell whom now. Only the present signers of a vault hear about it, and only if they took part
   * in it here, or anyone could put a name and a wallet on a vault and write to its owner.
   */
  due(now: number, limit: number): DueReminder[] {
    return this.#db
      .prepare(
        `SELECT * FROM (
           SELECT devices.id AS device, endpoint, p256dh, auth, questions.vault,
             vaults.terms ->> 'name' AS name, questions.id AS question,
             state ->> 'label' AS label, state ->> 'askedBy' = devices.wallet AS own,
             state ->> 'opensAt' AS opens_at,
             iif(status = 'waiting', state ->> 'waitsUntil', state ->> 'opensAt' - ${SEALING_GAP})
               AS until,
             CASE
               WHEN status = 'waiting' THEN 'waiting'
               WHEN EXISTS (
                 SELECT 1 FROM json_each(state, '$.sealedBy') WHERE value = devices.wallet
               ) THEN NULL
               WHEN asked.at IS NULL THEN 'asked'
               WHEN asked.at <= ?1 - ${QUIET} AND state ->> 'opensAt' <= ?1 + ${AHEAD} THEN 'soon'
             END AS moment
           FROM questions
           CROSS JOIN vaults ON vaults.id = questions.vault
           CROSS JOIN json_each(vaults.terms, '$.signers') AS signer
           CROSS JOIN devices ON devices.wallet = signer.value ->> 'wallet'
           LEFT JOIN reminded AS asked ON asked.device = devices.id AND asked.moment = 'asked'
             AND asked.vault = questions.vault AND asked.question = questions.id
           WHERE status IN ('asked', 'waiting') AND devices.next_try <= ?1
             AND ${tookPart("devices.wallet")}
         ) AS found
         WHERE moment IS NOT NULL AND until >= ?1 + iif(moment = 'waiting', ${LEAST.stop}, ${LEAST.answer})
           AND NOT EXISTS (
           SELECT 1 FROM reminded WHERE reminded.device = found.device
             AND reminded.vault = found.vault AND reminded.question = found.question
             AND reminded.moment = found.moment
         )
         ORDER BY moment = 'waiting' DESC, until LIMIT ?2`,
      )
      .all(now, limit)
      .map((row) => ({
        device: Number(row["device"]),
        at: {
          endpoint: String(row["endpoint"]),
          p256dh: String(row["p256dh"]),
          auth: String(row["auth"]),
        },
        moment: row["moment"] as Moment,
        vault: String(row["vault"]),
        name: String(row["name"]),
        question: Number(row["question"]),
        label: String(row["label"]),
        own: row["own"] === 1,
        opensAt: Number(row["opens_at"]),
        until: Number(row["until"]),
      }));
  }

  /** Never tells this device the same again. If it was forgotten meanwhile, there is nothing to note. */
  told({ device, vault, question, moment }: DueReminder, now: number): void {
    together(this.#db, () => {
      this.#db.prepare("UPDATE devices SET tries = 0, next_try = 0 WHERE id = ?").run(device);
      this.#db
        .prepare(
          `INSERT OR IGNORE INTO reminded (device, vault, question, moment, at)
           SELECT id, ?, ?, ?, ? FROM devices WHERE id = ?`,
        )
        .run(vault, question, moment, now, device);
      this.#db
        .prepare("DELETE FROM reminded WHERE device = ? AND at < ?")
        .run(device, now - LONGEST_LIFE);
    });
  }

  /** Its service didn't take a reminder, so it is left alone for a while. */
  failed({ device }: DueReminder, now: number): void {
    this.#db
      .prepare(
        `UPDATE devices SET tries = tries + 1,
           next_try = ?1 + min(${FIRST_PAUSE} << min(tries, 10), ${LONGEST_PAUSE}) WHERE id = ?2`,
      )
      .run(now, device);
    this.#db.prepare("DELETE FROM devices WHERE id = ? AND tries >= ?").run(device, GIVE_UP);
  }
}
