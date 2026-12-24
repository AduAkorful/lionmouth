import type { ChangeKind, VaultClient } from "@lionmouth/shared";
import type { rpc } from "@stellar/stellar-sdk";

import type { Network } from "./network.ts";

/** Something a vault announced. */
export interface Change {
  id: string;
  vault: string;
  question: number;
  kind: ChangeKind;
  signer: string | null;
  transaction: string;
  ledger: number;
  at: number;
}

export interface Changes {
  /**
   * Everything these vaults announced after a bookmark, and a bookmark for next time. Without a
   * bookmark it goes back as far as Stellar remembers, which is about a week.
   */
  since(vaults: readonly string[], bookmark: string | null): Promise<News>;
  /** A bookmark for this moment. */
  now(): Promise<string>;
}

export interface News {
  changes: Change[];
  bookmark: string;
}

/** Stellar takes at most five filters of five contracts in one request. */
const CONTRACTS_PER_FILTER = 5;
const VAULTS_PER_REQUEST = 25;
const PAGE = 100;
/** Stellar forgets old ledgers all the time, so the very oldest may be gone when we ask for it. */
const MARGIN = 100;
const OUT_OF_RANGE = -32_600;
/** A server can be a little behind the one we asked last. This many ledgers take over an hour. */
const FAR_AHEAD = 1_000;

type VaultEvent = NonNullable<ReturnType<VaultClient["parseEvent"]>>;

/** Every event the vault has, so a new one can't be forgotten here. */
const KINDS: Record<VaultEvent["name"], ChangeKind> = {
  Asked: "asked",
  Sealed: "sealed",
  Waiting: "waiting",
  Paid: "paid",
  Called: "called",
  Changed: "changed",
  NoMatch: "no-match",
  Stopped: "stopped",
};

export class StellarChanges implements Changes {
  readonly #network: Network;

  constructor(network: Network) {
    this.#network = network;
  }

  async now(): Promise<string> {
    return bookmarkAt((await this.#network.server.getLatestLedger()).sequence);
  }

  async since(vaults: readonly string[], bookmark: string | null): Promise<News> {
    const from = bookmark ?? (await this.#oldest());
    const news = await Promise.all(
      chunks(vaults, VAULTS_PER_REQUEST).map((some) => this.#follow(some, from)),
    );
    return {
      changes: news.flatMap((n) => n.changes),
      // Bookmarks are numbers with leading zeros, so they sort as text. Going back to the earliest
      // can repeat a change, but never skips one.
      bookmark: news.map((n) => n.bookmark).sort()[0] ?? from,
    };
  }

  async #follow(vaults: readonly string[], from: string): Promise<News> {
    const filters: rpc.Api.EventFilter[] = chunks(vaults, CONTRACTS_PER_FILTER).map((ids) => ({
      type: "contract",
      contractIds: ids,
    }));
    const changes: Change[] = [];
    let bookmark = from;
    for (;;) {
      const page = await this.#page(filters, bookmark);
      if (!page) break;
      for (const event of page.events) {
        const change = this.#read(event);
        if (change) changes.push(change);
      }
      bookmark = page.cursor;
      // Each request only looks through so many ledgers, so an empty page isn't always the last.
      if (page.events.length < PAGE && ledgerOf(bookmark) >= page.latestLedger) break;
    }
    return { changes, bookmark };
  }

  /** Null if this server hasn't got as far as the bookmark yet, so it has nothing new for us. */
  async #page(filters: rpc.Api.EventFilter[], cursor: string) {
    const { server } = this.#network;
    try {
      return await server.getEvents({ filters, cursor, limit: PAGE });
    } catch (error) {
      if ((error as { code?: number }).code !== OUT_OF_RANGE) throw error;
      const { oldestLedger, latestLedger } = await server.getHealth();
      const oldest = oldestLedger + MARGIN;
      const ledger = ledgerOf(cursor);
      if (ledger >= oldest && ledger <= latestLedger + FAR_AHEAD) return null;
      // We were away for longer than Stellar remembers, or the test network has started over. The
      // vaults themselves are read again anyway.
      return server.getEvents({ filters, cursor: bookmarkAt(oldest), limit: PAGE });
    }
  }

  async #oldest(): Promise<string> {
    const { oldestLedger } = await this.#network.server.getHealth();
    return bookmarkAt(oldestLedger + MARGIN);
  }

  #read(event: rpc.Api.EventResponse): Change | null {
    const vault = event.contractId?.contractId();
    const parsed = vault && this.#network.vault(vault).parseEvent(event.topic, event.value);
    const kind = parsed && KINDS[parsed.name];
    if (!kind) return null;
    return {
      id: event.id,
      vault,
      question: parsed.data.question,
      kind,
      signer: "signer" in parsed.data ? (parsed.data.signer ?? null) : null,
      transaction: event.txHash,
      ledger: event.ledger,
      at: Math.floor(Date.parse(event.ledgerClosedAt) / 1000),
    };
  }
}

/** Stellar numbers events by ledger first, so a bookmark can be made for the start of any ledger. */
function bookmarkAt(ledger: number): string {
  return `${(BigInt(ledger) << 32n).toString().padStart(19, "0")}-0000000000`;
}

function ledgerOf(bookmark: string): number {
  return Number(BigInt(bookmark.split("-")[0] ?? "0") >> 32n);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}
