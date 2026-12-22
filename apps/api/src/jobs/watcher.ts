import type { Change, Changes } from "../stellar/changes.ts";
import type { Store } from "../vaults/store.ts";
import { type Clock, clock, type Vaults } from "../vaults/vaults.ts";

/** Follows what the vaults announce, so the copy stays right even when others call them. */
export class Watcher {
  readonly #store: Store;
  readonly #changes: Changes;
  readonly #vaults: Vaults;
  readonly #now: Clock;

  constructor(store: Store, changes: Changes, vaults: Vaults, now: Clock = clock) {
    this.#store = store;
    this.#changes = changes;
    this.#vaults = vaults;
    this.#now = now;
  }

  async tick(): Promise<void> {
    const vaults = this.#store.followed(this.#now());
    const from = this.#store.bookmark() ?? (await this.#changes.now());
    const news = vaults.length > 0 ? await this.#changes.since(vaults, from) : null;
    if (news) await this.#apply(news.changes);
    // Moved only once everything before it is saved. After a crash, the same changes come again.
    this.#store.setBookmark(news?.bookmark ?? (await this.#changes.now()));

    // A vault we have only just met is already followed above. This adds what happened before that.
    for (const vault of this.#store.withoutHistory()) {
      const past = await this.#changes.since([vault], null);
      await this.#apply(past.changes);
      this.#store.gotHistory(vault);
    }
  }

  async #apply(changes: readonly Change[]): Promise<void> {
    if (changes.length === 0) return;
    this.#store.addChanges(changes);
    const vaults = new Set(changes.map((change) => change.vault));
    await Promise.all([...vaults].map((vault) => this.#vaults.refresh(vault)));
  }
}
