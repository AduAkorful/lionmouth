/** Starts Lionmouth's backend as a program of its own, as it runs on a server. */
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { say } from "./report.ts";

const MAIN = fileURLToPath(new URL("../apps/api/src/main.ts", import.meta.url));

export interface Backend {
  /** Where it listens. The API is under `/api`, and everything else is the app. */
  origin: string;
  process: ChildProcess;
}

/**
 * Starts a backend and waits until it listens. `code` is the hash of the vault code it works with, and
 * `maxFee` the most a new vault may cost it, in XLM. Without them it uses its own defaults. It only
 * makes vaults for the thief demo if `thiefVaults` says how many.
 */
export async function startBackend({
  database,
  code,
  maxFee,
  thiefVaults = 0,
}: {
  database: string;
  code?: string;
  maxFee?: string;
  thiefVaults?: number;
}): Promise<Backend> {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", MAIN], {
    env: {
      PORT: "0",
      DATABASE: database,
      THIEF_VAULTS: String(thiefVaults),
      ...(code && { VAULT_CODE: code }),
      ...(maxFee && { MAX_FEE: maxFee }),
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (text: string) => {
    output += text;
    for (const line of text.trimEnd().split("\n")) say(`  backend | ${line}`);
  });
  // A busy computer can take a while.
  for (let i = 0; i < 600; i += 1) {
    const origin = /Listening on (\S+)/.exec(output)?.[1];
    if (origin) return { origin, process: child };
    await sleep(100);
  }
  child.kill("SIGKILL");
  throw new Error("The backend didn't start.");
}

/** Stops it without warning, as a crash or a power cut would, and waits until it is gone. */
export async function killBackend({ process }: Backend): Promise<void> {
  const gone = once(process, "exit");
  process.kill("SIGKILL");
  await gone;
}
