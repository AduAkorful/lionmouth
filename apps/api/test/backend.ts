import { Opener } from "../src/jobs/opener.ts";
import { Watcher } from "../src/jobs/watcher.ts";
import { Live } from "../src/vaults/live.ts";
import { Store } from "../src/vaults/store.ts";
import { Vaults } from "../src/vaults/vaults.ts";
import type { FakeStellar } from "./stellar.ts";

/** Everything `main.ts` puts together, but connected to a stand-in for Stellar. */
export function startBackend(stellar: FakeStellar, database = ":memory:") {
  const store = new Store(database);
  const live = new Live();
  const vaults = new Vaults(store, stellar, stellar, live, stellar.clock);
  const watcher = new Watcher(store, stellar, vaults, stellar.clock);
  const opener = new Opener(store, stellar, stellar, vaults, stellar.drand, stellar.clock);
  return { store, live, vaults, watcher, opener };
}
