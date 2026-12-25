import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, expect, it } from "vitest";

import { turso } from "../src/vaults/turso.ts";

interface Asked {
  baton: string | null;
  requests: { type: string; batch?: { steps: { stmt: { sql: string } }[] } }[];
}

let server: Server;
let asked: Asked[];
let url: string;

/** Answers like Turso, but has dropped every stream by the time someone wants to go on with it. */
beforeEach(async () => {
  asked = [];
  server = createServer((request, reply) => {
    let body = "";
    request.on("data", (part) => (body += part));
    request.on("end", () => {
      const ask = JSON.parse(body) as Asked;
      asked.push(ask);
      if (ask.baton !== null) return reply.writeHead(400).end("The stream has expired");
      const results = ask.requests.map(({ type, batch }) => ({
        type: "ok",
        response:
          type === "batch"
            ? {
                type,
                result: {
                  step_results: batch!.steps.map(({ stmt }) => ({
                    cols: [{ name: "said" }],
                    rows: [[{ type: "text", value: stmt.sql }]],
                    affected_row_count: 0,
                    last_insert_rowid: null,
                  })),
                  step_errors: batch!.steps.map(() => null),
                },
              }
            : { type, is_autocommit: true },
      }));
      reply.setHeader("Content-Type", "application/json");
      return reply.end(JSON.stringify({ baton: "a stream", base_url: null, results }));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise((closed) => server.close(closed)));

it("works after a quiet while, when the server has dropped the stream", async () => {
  const remote = turso(url, "");
  for (const sql of ["SELECT 1", "SELECT 2"]) {
    const [rows] = await remote([{ sql }]);
    expect(rows!.map((row) => row["said"])).toEqual([sql]);
  }
});

it("does everything in one transaction, and closes the stream", async () => {
  await turso(url, "")([{ sql: "DELETE FROM a" }, { sql: "DELETE FROM b" }]);
  expect(asked[0]!.requests[0]!.batch!.steps.map(({ stmt }) => stmt.sql)).toEqual([
    "BEGIN IMMEDIATE",
    "DELETE FROM a",
    "DELETE FROM b",
    "COMMIT",
    "ROLLBACK",
  ]);
  await expect.poll(() => asked[1]).toEqual({ baton: "a stream", requests: [{ type: "close" }] });
});
