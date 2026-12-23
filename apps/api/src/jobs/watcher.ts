import { log } from "../log.ts";
import type { Changes } from "../stellar/changes.ts";
import type { Store } from "../vaults/store.ts";
import { type Clock, clock, type Vaults } from "../vaults/vaults.ts";

/** How many vaults to read again in one look. The next look takes the next ones. */
const AT_ONCE = 10;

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
    await this.#listen();
    this.#vaults.heardEverything();
    await this.#readAgain();
  }

  /** Writes down what was announced, and which questions have to be read again because of it. */
  async #listen(): Promise<void> {
    const vaults = this.#store.followed(this.#now());
    const from = this.#store.bookmark() ?? (await this.#changes.now());
    const news = vaults.length > 0 ? await this.#changes.since(vaults, from) : null;
    if (news) this.#store.addChanges(news.changes);
    // Moved only once everything before it is saved. After a crash, the same changes come again.
    this.#store.setBookmark(news?.bookmark ?? (await this.#changes.now()));

    // A vault we have only just met is already followed above. This adds what happened before that.
    for (const vault of this.#store.withoutHistory()) {
      const past = await this.#changes.since([vault], null);
      this.#store.addChanges(past.changes);
      this.#store.gotHistory(vault);
    }
  }

  /** A vault that can't be read now stays on the list, and holds up none of the others. */
  async #readAgain(): Promise<void> {
    const vaults = this.#store.vaultsToRead(this.#now(), AT_ONCE);
    await Promise.all(
      vaults.map((vault) =>
        this.#vaults
          .refresh(vault)
          .catch((error: unknown) => log(`Couldn't read ${vault} again`, error)),
      ),
    );
  }
}
