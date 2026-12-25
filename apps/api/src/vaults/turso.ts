import { connect } from "@tursodatabase/serverless";

import type { Remote } from "./mirror.ts";

/** How long a reply may take, in milliseconds. */
const PATIENCE = 10_000;

/** A database at https://turso.tech, or on a Turso server of your own. */
export function turso(url: string, authToken: string): Remote {
  return async (statements) => {
    // A connection keeps a stream open at the server, which drops it after ten quiet seconds. The next
    // thing sent through it would fail. So each transaction has one of its own.
    const connection = connect({ url, authToken, defaultQueryTimeout: PATIENCE });
    try {
      const results = (await connection.batch([...statements], "immediate")) as {
        rows: Awaited<ReturnType<Remote>>[number];
      }[];
      return results.map(({ rows }) => rows);
    } finally {
      // Only tidying up, so nobody waits for it. It never fails.
      void connection.close();
    }
  };
}
