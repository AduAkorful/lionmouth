import { beforeEach, describe, expect, it, vi } from "vitest";

import { StellarChanges } from "../src/stellar/changes.ts";
import type { Network } from "../src/stellar/network.ts";
import { newAddress, VAULT } from "./stellar.ts";

const at = (ledger: number, event = 0) =>
  `${(BigInt(ledger) << 32n).toString().padStart(19, "0")}-${String(event).padStart(10, "0")}`;

interface Request {
  filters: { contractIds: string[] }[];
  cursor: string;
  limit: number;
}

/** A server that remembers the ledgers from 1,000 to 9,000, and looks through 2,000 at a time. */
const events: { ledger: number; vault: string }[] = [];
const health = { oldestLedger: 1_000, latestLedger: 9_000 };
const getEvents = vi.fn(async ({ filters, cursor, limit }: Request) => {
  const from = Number(BigInt(cursor.split("-")[0]!) >> 32n);
  if (from < health.oldestLedger || from > health.latestLedger) {
    throw Object.assign(new Error("out of range"), { code: -32_600 });
  }
  const wanted = filters.flatMap(({ contractIds }) => contractIds);
  const to = Math.min(from + 2_000, health.latestLedger);
  const found = events
    .map((event, i) => ({ ...event, id: at(event.ledger, i + 1) }))
    .filter(({ ledger, vault, id }) => id > cursor && ledger <= to && wanted.includes(vault))
    .slice(0, limit);
  return {
    events: found.map(({ id, ledger, vault }) => ({
      id,
      ledger,
      contractId: { contractId: () => vault },
      topic: [],
      value: null,
      txHash: `tx-${ledger}`,
      ledgerClosedAt: "2026-12-22T00:00:00Z",
    })),
    cursor: found.length === limit ? found.at(-1)!.id : at(to, 4_294_967_295),
    latestLedger: health.latestLedger,
  };
});

const network = {
  server: {
    getEvents,
    getHealth: async () => health,
    getLatestLedger: async () => ({ sequence: 9_000 }),
  },
  vault: () => ({ parseEvent: () => ({ name: "Asked", data: { question: 1, signer: "G" } }) }),
};
const changes = new StellarChanges(network as unknown as Network);
const since = async (bookmark: string | null, vaults = [VAULT]) => {
  const news = await changes.since(vaults, bookmark);
  return { ledgers: news.changes.map(({ ledger }) => ledger), bookmark: news.bookmark };
};

beforeEach(() => {
  events.length = 0;
  Object.assign(health, { oldestLedger: 1_000, latestLedger: 9_000 });
  getEvents.mockClear();
});

describe("StellarChanges", () => {
  it("reads on until the newest ledger, through empty stretches and full pages", async () => {
    events.push({ ledger: 2_000, vault: VAULT });
    for (let i = 0; i < 250; i += 1) events.push({ ledger: 8_000, vault: VAULT });
    const { ledgers, bookmark } = await since(null);
    expect(ledgers).toHaveLength(251);
    expect(await since(bookmark)).toEqual({ ledgers: [], bookmark });
    events.push({ ledger: 9_001, vault: VAULT });
    health.latestLedger = 9_001;
    expect((await since(bookmark)).ledgers).toEqual([9_001]);
  });

  it("asks about any number of vaults, and goes on from where the slowest one is", async () => {
    const vaults = Array.from({ length: 60 }, () => newAddress());
    for (const vault of vaults) events.push({ ledger: 5_000, vault });
    const { ledgers, bookmark } = await since(at(4_000), vaults);
    expect(ledgers).toHaveLength(60);
    expect(bookmark >= at(9_000)).toBe(true);
    for (const [{ filters }] of getEvents.mock.calls) {
      expect(filters.length).toBeLessThanOrEqual(5);
      for (const { contractIds } of filters) expect(contractIds.length).toBeLessThanOrEqual(5);
    }
  });

  it("starts with the oldest that Stellar remembers after a long time away", async () => {
    events.push({ ledger: 900, vault: VAULT }, { ledger: 1_500, vault: VAULT });
    expect((await since(at(500))).ledgers).toEqual([1_500]);
  });

  it("waits for a server that is a little behind, instead of hearing everything again", async () => {
    events.push({ ledger: 8_999, vault: VAULT });
    const { bookmark } = await since(null);
    for (const latestLedger of [8_999, 8_995, 8_100]) {
      health.latestLedger = latestLedger;
      expect(await since(bookmark)).toEqual({ ledgers: [], bookmark });
    }
  });

  it("starts over when the test network has started over", async () => {
    Object.assign(health, { oldestLedger: 2, latestLedger: 300 });
    events.push({ ledger: 200, vault: VAULT });
    expect((await since(at(9_000))).ledgers).toEqual([200]);
  });

  it("passes on any other trouble", async () => {
    getEvents.mockRejectedValueOnce(new Error("fetch failed"));
    await expect(since(at(5_000))).rejects.toThrow("fetch failed");
  });
});
