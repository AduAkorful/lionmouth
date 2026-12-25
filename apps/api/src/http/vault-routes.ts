import { type CallRequest, recordsName } from "@lionmouth/shared";
import { StrKey } from "@stellar/stellar-sdk";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";

import { NotAVault } from "../errors.ts";
import type { Live } from "../vaults/live.ts";
import { recordsOf } from "../vaults/records.ts";
import type { Vaults } from "../vaults/vaults.ts";
import { check, limitBody, readBody, wallet } from "./request.ts";

/** Proxies close connections that stay quiet for longer. */
const QUIET = 20_000;

/**
 * In base 64. A sealed answer with the longest call and a quantum-safe signature takes about 14,000
 * bytes, and it is in there twice: once in the call, and once in what the signer approves.
 */
const LONGEST_TRANSACTION = 40_960;

const Call: z.ZodType<CallRequest> = z.strictObject({
  transaction: z.base64().min(1).max(LONGEST_TRANSACTION),
});

/** Reading vaults, following them live, and sending what their signers signed. */
export function vaultRoutes(vaults: Vaults, live: Live, limitCalls: MiddlewareHandler): Hono {
  const app = new Hono();

  app.get("/wallets/:wallet/vaults", async (c) =>
    c.json(await vaults.ofWallet(check(wallet, c.req.param("wallet")))),
  );

  app.get("/vaults/:id", async (c) => c.json(await vaults.view(addressOf(c))));

  app.get("/vaults/:id/records", async (c) => {
    const vault = await vaults.withAll(addressOf(c));
    return c.body(recordsOf(vault), 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${recordsName(vault)}"`,
    });
  });

  app.get("/vaults/:id/live", async (c) => {
    const vault = addressOf(c);
    await vaults.view(vault);
    return streamSSE(c, async (stream) => {
      let wake = () => {};
      const stop = live.listen(vault, () => wake());
      stream.onAbort(() => wake());
      let last = "";
      while (!stream.aborted && !live.closed) {
        const changed = new Promise<void>((resolve) => (wake = resolve));
        // Not only the saved copy, because vaults don't announce deposits.
        const view = JSON.stringify(await vaults.view(vault));
        await stream.writeSSE(
          view === last ? { event: "quiet", data: "" } : { event: "vault", data: view },
        );
        last = view;
        await Promise.race([changed, stream.sleep(QUIET)]);
      }
      stop();
    });
  });

  app.post("/vaults/:id/calls", limitCalls, limitBody, async (c) =>
    c.json(await vaults.call(addressOf(c), await readBody(c, Call))),
  );

  return app;
}

function addressOf(c: Context): string {
  const id = c.req.param("id") ?? "";
  if (!StrKey.isValidContract(id)) throw new NotAVault();
  return id;
}
