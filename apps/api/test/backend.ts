import { createApp } from "../src/http/app.ts";
import { Keeper } from "../src/jobs/keeper.ts";
import type { OnTime } from "../src/jobs/on-time.ts";
import { Opener } from "../src/jobs/opener.ts";
import { Runner } from "../src/jobs/runner.ts";
import { Watcher } from "../src/jobs/watcher.ts";
import { Push } from "../src/reminders/push.ts";
import { ReminderStore } from "../src/reminders/reminder-store.ts";
import { Reminders } from "../src/reminders/reminders.ts";
import { SetupStore } from "../src/setups/setup-store.ts";
import { Setups } from "../src/setups/setups.ts";
import { Games } from "../src/thief/games.ts";
import { openDatabase } from "../src/vaults/database.ts";
import { Live } from "../src/vaults/live.ts";
import { Store } from "../src/vaults/store.ts";
import { Vaults } from "../src/vaults/vaults.ts";
import { FakeServices } from "./services.ts";
import type { FakeStellar } from "./stellar.ts";

/** Does whatever is due now, and waits until it is done. */
export async function work({ onTime }: { onTime: OnTime }): Promise<void> {
  onTime.look();
  await onTime.finish();
}

/** Everything `main.ts` puts together, but connected to a stand-in for Stellar. */
export function startBackend(
  stellar: FakeStellar,
  file = ":memory:",
  services = new FakeServices(),
) {
  const { clock } = stellar;
  const database = openDatabase(file);
  const store = new Store(database);
  const setupStore = new SetupStore(database);
  const live = new Live();
  const vaults = new Vaults(store, stellar, stellar, live, clock, { patience: 50, pause: 0 });
  const setups = new Setups(setupStore, stellar, stellar, vaults, clock, 0);
  const watcher = new Watcher(store, stellar, vaults, clock);
  const opener = new Opener(store, stellar, stellar, vaults, stellar.drand, clock);
  const runner = new Runner(store, stellar, stellar, vaults, stellar.drand, clock);
  const keeper = new Keeper(setupStore, setups, vaults);
  const { wallets, drand } = stellar;
  const stage = { vaults, reader: stellar, wallets, drand, now: clock, pause: 0 };
  const games = new Games(setups, stage, 1);
  const reminderStore = new ReminderStore(database);
  const push = new Push(
    reminderStore.pushKey(),
    "https://lionmouth.example",
    clock,
    services.fetch,
  );
  const reminders = new Reminders(reminderStore, push, vaults, clock);
  const app = createApp({ vaults, setups, games, reminders, live }, () => "someone");
  return {
    database,
    store,
    setupStore,
    live,
    vaults,
    setups,
    watcher,
    opener,
    runner,
    keeper,
    games,
    reminders,
    services,
    app,
  };
}
