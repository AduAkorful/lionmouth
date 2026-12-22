/** Tells open pages that a vault changed. */
export class Live {
  readonly #listeners = new Map<string, Set<() => void>>();
  #closed = false;

  get closed(): boolean {
    return this.#closed;
  }

  /** Calls `listener` after each change, until the returned function is called. */
  listen(vault: string, listener: () => void): () => void {
    const listeners = this.#listeners.get(vault) ?? new Set();
    this.#listeners.set(vault, listeners.add(listener));
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.#listeners.delete(vault);
    };
  }

  changed(vault: string): void {
    for (const listener of this.#listeners.get(vault) ?? []) listener();
  }

  /** Lets every open page go, so the server can stop. */
  close(): void {
    this.#closed = true;
    for (const vault of [...this.#listeners.keys()]) this.changed(vault);
  }
}
