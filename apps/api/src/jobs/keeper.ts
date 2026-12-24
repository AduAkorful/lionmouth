import { NotAVault } from "../errors.ts";
import { log } from "../log.ts";
import type { SetupStore } from "../setups/setup-store.ts";
import type { Setups } from "../setups/setups.ts";
import type { Vaults } from "../vaults/vaults.ts";

/** Looks after the vaults that are, or were, set up here. */
export class Keeper {
  readonly #store: SetupStore;
  readonly #setups: Setups;
  readonly #vaults: Vaults;
  /** Vaults that don't run our code. That can't change, so there is no use in asking again. */
  readonly #foreign = new Set<string>();

  constructor(store: SetupStore, setups: Setups, vaults: Vaults) {
    this.#store = store;
    this.#setups = setups;
    this.#vaults = vaults;
  }

  async tick(): Promise<void> {
    await this.#setups.tidy();
    // After the copy was thrown away, nobody should have to open their vault before it is known again.
    for (const vault of this.#store.unknownVaults()) {
      if (this.#foreign.has(vault)) continue;
      await this.#vaults.view(vault).catch((error: unknown) => {
        if (error instanceof NotAVault) this.#foreign.add(vault);
        log(`Couldn't find vault ${vault} again`, error);
      });
    }
  }
}
