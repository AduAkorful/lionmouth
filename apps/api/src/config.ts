import { VAULT_RELEASES } from "@lionmouth/shared";
import { z } from "zod";

const Settings = z.object({
  PORT: z.coerce.number().int().min(0).max(65_535).default(8787),
  /** Where the local copy lives. It can be deleted at any time and is then rebuilt. */
  DATABASE: z.string().min(1).default("data/lionmouth.db"),
  RPC_URL: z.url().default("https://soroban-testnet.stellar.org"),
  /** Hashes of the vault code to work with, separated by commas. */
  VAULT_CODE: z
    .string()
    .transform((list) => list.split(","))
    .pipe(z.array(z.string().regex(/^[0-9a-f]{64}$/, "Each hash must be 64 hex characters.")))
    .default([...VAULT_RELEASES]),
  /** Set to true only behind a proxy that adds each visitor's address to X-Forwarded-For. */
  BEHIND_PROXY: z.stringbool().default(false),
});

export type Config = z.infer<typeof Settings>;

export function readConfig(env: Record<string, string | undefined>): Config {
  const result = Settings.safeParse(env);
  if (!result.success) throw new Error(`Wrong settings:\n${z.prettifyError(result.error)}`);
  return result.data;
}
