import { fileURLToPath } from "node:url";

import { VAULT_CODE } from "@lionmouth/shared";
import { z } from "zod";

const UNITS_PER_XLM = 10_000_000;

const Settings = z.object({
  PORT: z.coerce.number().int().min(0).max(65_535).default(8787),
  /**
   * Holds the local copy, and the vaults people are setting up. If it is deleted, the copy is rebuilt
   * as people open their vaults, but unfinished setups are lost.
   */
  DATABASE: z.string().min(1).default("data/vaults.db"),
  /**
   * For a host whose disk is wiped whenever the server restarts. All of it is then kept in this Turso
   * database (https://turso.tech), and `DATABASE` isn't used.
   */
  TURSO_DATABASE_URL: z
    .union([z.literal(""), z.url({ protocol: /^(libsql|turso|https?)$/ })])
    .default(""),
  TURSO_AUTH_TOKEN: z.string().default(""),
  RPC_URL: z.url().default("https://soroban-testnet.stellar.org"),
  /** The hash of the vault code to work with. */
  VAULT_CODE: z
    .string()
    .regex(/^[0-9a-f]{64}$/, "The hash must be 64 hex characters.")
    .default(VAULT_CODE),
  /**
   * The most that creating a vault may cost us, in XLM. Any other call may cost half of it. A new
   * account gets 10,000 on the test network, and has to keep a little.
   *
   * Storage gets much dearer while that network is full. On 22 December 2026 the price doubled in four
   * hours, and a small vault cost 55 XLM. The default leaves room for ninety times that.
   */
  MAX_FEE: z.coerce
    .number()
    .positive()
    .max(9_000)
    .transform((xlm) => BigInt(Math.round(xlm * UNITS_PER_XLM)))
    .default(50_000_000_000n),
  /** The folder with the built app. Without it, only the API is served. */
  WEB: z
    .string()
    .min(1)
    .default(fileURLToPath(new URL("../../web/dist", import.meta.url))),
  /**
   * How many vaults to keep ready for the thief demo. Each takes about two minutes to make and some
   * 1,000 of the test XLM that is free. With 0, there is no demo.
   */
  THIEF_VAULTS: z.coerce.number().int().min(0).max(10).default(1),
  /**
   * Lets signers use a wallet on their phone. Get a project ID at https://dashboard.walletconnect.com and allow
   * the app's address there. Without one, the app offers the wallets in the browser only.
   */
  WALLETCONNECT_PROJECT_ID: z
    .union([z.literal(""), z.string().regex(/^[0-9a-f]{32}$/, "The ID must be 32 hex characters.")])
    .default(""),
  /** The server that passes messages between the app and a phone. Only a test needs another one. */
  WALLETCONNECT_RELAY: z
    .url({ protocol: /^wss?$/ })
    .default("wss://relay.walletconnect.org")
    .transform((url) => url.replace(/\/$/, "")),
  /**
   * Where the browsers' notification services can reach whoever runs this server, as `mailto:` or
   * `https:`. They see it with every reminder. Apple takes none without it, so iPhones get none.
   */
  CONTACT: z.union([z.literal(""), z.url({ protocol: /^(mailto|https)$/ })]).default(""),
  /**
   * Behind a proxy, every visitor seems to come from the proxy. This is the header in which it says who
   * they really are, such as X-Forwarded-For. If it puts a list there, the last address counts, because
   * visitors can write the others themselves.
   */
  VISITOR_HEADER: z.string().default(""),
});

export type Config = z.infer<typeof Settings>;

export function readConfig(env: Record<string, string | undefined>): Config {
  const result = Settings.safeParse(env);
  if (!result.success) throw new Error(`Wrong settings:\n${z.prettifyError(result.error)}`);
  return result.data;
}
