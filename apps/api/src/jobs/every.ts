import { setTimeout as sleep } from "node:timers/promises";

import { log } from "../log.ts";

/**
 * Repeats a job with a pause in between, and never overlaps it with itself. A failure is logged and
 * the job runs again next time. The returned function stops it and waits for the current run.
 */
export function every(pause: number, name: string, job: () => Promise<void>): () => Promise<void> {
  const stop = new AbortController();
  const done = (async () => {
    while (!stop.signal.aborted) {
      await job().catch((error: unknown) => log(`${name} failed`, error));
      await sleep(pause, undefined, { signal: stop.signal }).catch(() => {});
    }
  })();
  return () => {
    stop.abort();
    return done;
  };
}
