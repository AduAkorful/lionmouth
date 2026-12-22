import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Keypair } from "@stellar/stellar-sdk";
import type { Context } from "hono";

import { readConfig } from "./config.ts";
import { createApp } from "./http/app.ts";
import { every } from "./jobs/every.ts";
import { Opener } from "./jobs/opener.ts";
import { Watcher } from "./jobs/watcher.ts";
import { log } from "./log.ts";
import { StellarChanges } from "./stellar/changes.ts";
import { FeeAccounts } from "./stellar/fee-accounts.ts";
import { Network } from "./stellar/network.ts";
import { StellarReader } from "./stellar/reader.ts";
import { StellarSender } from "./stellar/sender.ts";
import { Live } from "./vaults/live.ts";
import { Store } from "./vaults/store.ts";
import { Vaults } from "./vaults/vaults.ts";

const FEE_ACCOUNTS = 3;

const config = readConfig(process.env);
const network = new Network(config.RPC_URL);
const accounts = new FeeAccounts(async () => {
  const account = Keypair.random();
  await network.server.fundAddress(account.publicKey());
  return account;
}, FEE_ACCOUNTS);

const store = new Store(config.DATABASE);
const live = new Live();
const reader = new StellarReader(network, config.VAULT_CODE);
const sender = new StellarSender(network, accounts);
const vaults = new Vaults(store, reader, sender, live);
const watcher = new Watcher(store, new StellarChanges(network), vaults);
const opener = new Opener(store, reader, sender, vaults);

const jobs = [
  every(4_000, "Watching vaults", () => watcher.tick()),
  every(1_000, "Opening answers", () => opener.tick()),
];
accounts.prepare().catch((error: unknown) => log("No fee accounts yet", error));

const app = createApp(vaults, live, visitor);
const server = serve({ fetch: app.fetch, port: config.PORT }, ({ port }) => {
  log(`Listening on http://localhost:${port}`);
});

/** Behind a proxy, every connection comes from the proxy. The last address in the header is its own word. */
function visitor(c: Context): string {
  const forwarded = config.BEHIND_PROXY && c.req.header("X-Forwarded-For")?.split(",").at(-1);
  return (forwarded || getConnInfo(c).remote.address || "unknown").trim();
}

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  log("Stopping");
  live.close();
  server.close();
  await Promise.all(jobs.map((stopJob) => stopJob()));
  store.close();
  process.exit();
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
