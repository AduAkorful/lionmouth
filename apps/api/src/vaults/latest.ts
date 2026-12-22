/**
 * Runs a job once at a time per key. Asking while it runs queues exactly one more run, however often
 * it is asked, so everyone who asked gets a result that is newer than their request.
 */
export class Latest {
  readonly #job: (key: string) => Promise<void>;
  readonly #running = new Map<string, Promise<void>>();
  readonly #queued = new Map<string, Promise<void>>();

  constructor(job: (key: string) => Promise<void>) {
    this.#job = job;
  }

  run(key: string): Promise<void> {
    const queued = this.#queued.get(key);
    if (queued) return queued;
    const running = this.#running.get(key);
    if (!running) return this.#start(key);
    const next = running
      .catch(() => {})
      .then(() => {
        this.#queued.delete(key);
        return this.#start(key);
      });
    this.#queued.set(key, next);
    return next;
  }

  #start(key: string): Promise<void> {
    const run = this.#job(key).finally(() => {
      if (this.#running.get(key) === run) this.#running.delete(key);
    });
    this.#running.set(key, run);
    return run;
  }
}
