import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { DRAND } from "@lionmouth/shared";
import { Keypair } from "@stellar/stellar-sdk";
import type { Context } from "hono";

import { readConfig } from "./config.ts";
import { createApp } from "./http/app.ts";
import { visitorAt } from "./http/rate-limit.ts";
import { serveWeb } from "./http/web.ts";
import { every } from "./jobs/every.ts";
import { Keeper } from "./jobs/keeper.ts";
import { Opener } from "./jobs/opener.ts";
import { Runner } from "./jobs/runner.ts";
import { Watcher } from "./jobs/watcher.ts";
import { log } from "./log.ts";
import { Push } from "./reminders/push.ts";
import { ReminderStore } from "./reminders/reminder-store.ts";
import { Reminders } from "./reminders/reminders.ts";
import { SetupStore } from "./setups/setup-store.ts";
import { Setups } from "./setups/setups.ts";
import { StellarChanges } from "./stellar/changes.ts";
import { FeeAccounts } from "./stellar/fee-accounts.ts";
import { Network } from "./stellar/network.ts";
import { StellarReader } from "./stellar/reader.ts";
import { StellarSender } from "./stellar/sender.ts";
import { StellarWallets } from "./stellar/wallets.ts";
import { Games } from "./thief/games.ts";
import { openDatabase } from "./vaults/database.ts";
import { Live } from "./vaults/live.ts";
import { Mirror } from "./vaults/mirror.ts";
import { Store } from "./vaults/store.ts";
import { turso } from "./vaults/turso.ts";
import { clock, Vaults } from "./vaults/vaults.ts";

/** How many openings, payments and new vaults can be sent at the same time. */
const FEE_ACCOUNTS = 3;

const config = readConfig(process.env);
const network = new Network(config.RPC_URL);
const accounts = new FeeAccounts(
  async () => {
    const account = Keypair.random();
    await network.server.fundAddress(account.publicKey());
    return account;
  },
  (account) => network.spendable(account),
  FEE_ACCOUNTS,
);

const inTurso = config.TURSO_DATABASE_URL !== "";
const database = openDatabase(inTurso ? ":memory:" : config.DATABASE);
const mirror = inTurso
  ? await Mirror.open(database, turso(config.TURSO_DATABASE_URL, config.TURSO_AUTH_TOKEN))
  : null;
/** A database on this computer has kept everything as soon as it is written. */
const saved = async () => mirror?.save();
const store = new Store(database);
const setupStore = new SetupStore(database);
const live = new Live();
const reader = new StellarReader(network, config.VAULT_CODE);
const sender = new StellarSender(network, accounts, config.VAULT_CODE, config.MAX_FEE);
const vaults = new Vaults(store, reader, sender, live);
const setups = new Setups(setupStore, reader, sender, vaults);
const watcher = new Watcher(store, new StellarChanges(network), vaults);
const opener = new Opener(store, reader, sender, vaults);
const runner = new Runner(store, reader, sender, vaults);
const keeper = new Keeper(setupStore, setups, vaults);
const wallets = new StellarWallets(network, accounts);
const games = new Games(
  setups,
  { vaults, reader, wallets, drand: DRAND, now: clock, pause: 2_000 },
  config.THIEF_VAULTS,
);
const reminderStore = new ReminderStore(database);
const push = new Push(reminderStore.pushKey(), config.CONTACT || null, clock);
// Browsers are about to be told the key, and wouldn't take reminders with another one.
await saved();
const reminders = new Reminders(reminderStore, push, vaults);

const jobs = [
  every(4_000, "Watching vaults", () => watcher.tick()),
  every(1_000, "Opening answers", async () => opener.onTime.look()),
  every(1_000, "Paying what waited", async () => runner.onTime.look()),
  every(30_000, "Looking after setups", () => keeper.tick()),
  every(1_000, "Playing the thief demo", async () => games.tick()),
  every(2_000, "Reminding signers", () => reminders.tick()),
  every(1_000, "Saving", async () => {
    if (!mirror?.replaced) await saved();
  }),
];
accounts.prepare().catch((error: unknown) => log("No fee accounts yet", error));

const web = serveWeb(config.WEB);
if (!web) log(`There is no built app in ${config.WEB}, so only the API is served`);
const phones = config.WALLETCONNECT_PROJECT_ID
  ? { projectId: config.WALLETCONNECT_PROJECT_ID, relay: config.WALLETCONNECT_RELAY }
  : null;
const app = createApp({ vaults, setups, games, reminders, live }, visitor, { web, phones, saved });
const server = serve({ fetch: app.fetch, port: config.PORT }, ({ port }) => {
  log(`Listening on http://localhost:${port}`);
});

function visitor(c: Context): string {
  const named = config.VISITOR_HEADER && c.req.header(config.VISITOR_HEADER)?.split(",").at(-1);
  return visitorAt((named || getConnInfo(c).remote.address || "unknown").trim());
}

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  log("Stopping");
  live.close();
  server.close();
  await Promise.all(jobs.map((stopJob) => stopJob()));
  await Promise.all([opener.onTime.finish(), runner.onTime.finish()]);
  if (!mirror?.replaced) {
    await saved().catch((error: unknown) => log("The last changes weren't saved", error));
  }
  database.close();
  process.exit();
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
