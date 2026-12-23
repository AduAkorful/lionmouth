import type { DatabaseSync } from "node:sqlite";

import type { SetupTerms, SetupView } from "@lionmouth/shared";

/** A vault we tried to create without hearing what became of it. */
export interface Attempt {
  vault: string;
  /** After this moment, in seconds since 1970, it can no longer appear. */
  until: number;
}

/**
 * The vaults people are setting up here, and the ones that came of it. Unlike the copy of what the
 * vaults say, this exists nowhere else.
 */
export class SetupStore {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  add(id: string, terms: SetupTerms, ownerHash: Uint8Array, now: number, expiresAt: number): void {
    this.#db
      .prepare(
        "INSERT INTO setups (id, terms, owner_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(id, JSON.stringify(terms), ownerHash, now, expiresAt);
  }

  /** An unfinished setup is gone once it expires, except while a vault may have come of it. */
  find(id: string, now: number): Omit<SetupView, "creating"> | null {
    const row = this.#db
      .prepare(
        `SELECT * FROM setups WHERE id = ?
           AND (vault IS NOT NULL OR expires_at > ? OR id IN (SELECT setup FROM attempts))`,
      )
      .get(id, now);
    if (!row) return null;
    const terms = JSON.parse(String(row["terms"])) as SetupTerms;
    const seats = this.#db.prepare("SELECT * FROM seats WHERE setup = ?").all(id);
    return {
      id,
      terms,
      seats: terms.signers.map(({ name }, seat) => {
        const taken = seats.find((row) => row["seat"] === seat);
        return {
          name,
          wallet: taken ? String(taken["wallet"]) : null,
          signature: taken ? String(taken["signature"]) : null,
          quantumSafe: (taken?.["quantum_safe"] as string | null | undefined) ?? null,
        };
      }),
      vault: row["vault"] as string | null,
      createdAt: Number(row["created_at"]),
      expiresAt: Number(row["expires_at"]),
    };
  }

  /** SHA-256 of the owner code. The code itself is never stored. */
  ownerHash(id: string): Uint8Array | null {
    const row = this.#db.prepare("SELECT owner_hash FROM setups WHERE id = ?").get(id);
    return (row?.["owner_hash"] as Uint8Array | undefined) ?? null;
  }

  /** `quantumSafe` is the SHA-256 of the key they will answer with, unless that is their wallet's. */
  takeSeat(
    id: string,
    seat: number,
    wallet: string,
    signature: string,
    quantumSafe: string | null,
  ): void {
    this.#db
      .prepare(
        "INSERT INTO seats (setup, seat, wallet, signature, quantum_safe) VALUES (?, ?, ?, ?, ?)",
      )
      .run(id, seat, wallet, signature, quantumSafe);
  }

  freeSeat(id: string, seat: number): void {
    this.#db.prepare("DELETE FROM seats WHERE setup = ? AND seat = ?").run(id, seat);
  }

  remove(id: string): void {
    this.#db.prepare("DELETE FROM setups WHERE id = ? AND vault IS NULL").run(id);
  }

  addAttempt(id: string, { vault, until }: Attempt): void {
    this.#db
      .prepare(
        `INSERT INTO attempts (vault, setup, until) VALUES (?, ?, ?)
         ON CONFLICT (vault) DO UPDATE SET until = excluded.until`,
      )
      .run(vault, id, until);
  }

  attempts(id: string): Attempt[] {
    return this.#db
      .prepare("SELECT vault, until FROM attempts WHERE setup = ? ORDER BY until")
      .all(id)
      .map((row) => ({ vault: String(row["vault"]), until: Number(row["until"]) }));
  }

  forgetAttempt(vault: string): void {
    this.#db.prepare("DELETE FROM attempts WHERE vault = ?").run(vault);
  }

  /** Setups with a vault that may or may not exist. */
  uncertain(): string[] {
    const rows = this.#db.prepare("SELECT DISTINCT setup FROM attempts").all();
    return rows.map((row) => String(row["setup"]));
  }

  finish(id: string, vault: string, now: number): void {
    this.#db
      .prepare("UPDATE setups SET vault = ?, vault_at = ? WHERE id = ? AND vault IS NULL")
      .run(vault, now, id);
  }

  /** Deletes what `find` no longer shows. */
  forgetExpired(now: number): void {
    this.#db
      .prepare(
        `DELETE FROM setups WHERE vault IS NULL AND expires_at <= ?
           AND id NOT IN (SELECT setup FROM attempts)`,
      )
      .run(now);
  }

  /** Vaults that were made here and that the copy doesn't have, newest first. */
  unknownVaults(): string[] {
    return this.#db
      .prepare(
        `SELECT vault FROM setups WHERE vault IS NOT NULL AND vault NOT IN (SELECT id FROM vaults)
         ORDER BY vault_at DESC`,
      )
      .all()
      .map((row) => String(row["vault"]));
  }
}
