import { fileURLToPath } from "node:url";

import { VAULT_RELEASES } from "@lionmouth/shared";
import { z } from "zod";

const UNITS_PER_XLM = 10_000_000;

const Settings = z.object({
  PORT: z.coerce.number().int().min(0).max(65_535).default(8787),
  /**
   * Holds the local copy, and the vaults people are setting up. If it is deleted, the copy is rebuilt
   * as people open their vaults, but unfinished setups are lost.
   */
  DATABASE: z.string().min(1).default("data/vaults.db"),
  RPC_URL: z.url().default("https://soroban-testnet.stellar.org"),
  /** Hashes of the vault code to work with, separated by commas. New vaults get the last one. */
  VAULT_CODE: z
    .string()
    .transform((list) => list.split(","))
    .pipe(z.array(z.string().regex(/^[0-9a-f]{64}$/, "Each hash must be 64 hex characters.")))
    .default([...VAULT_RELEASES]),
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
  /** Set to true only behind a proxy that adds each visitor's address to X-Forwarded-For. */
  BEHIND_PROXY: z.stringbool().default(false),
});

export type Config = z.infer<typeof Settings>;

export function readConfig(env: Record<string, string | undefined>): Config {
  const result = Settings.safeParse(env);
  if (!result.success) throw new Error(`Wrong settings:\n${z.prettifyError(result.error)}`);
  return result.data;
}
