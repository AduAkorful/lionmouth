import type { ErrorReply } from "@lionmouth/shared";
import { StrKey } from "@stellar/stellar-sdk";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { z } from "zod";

import { NotAVault, Refused, Unavailable } from "../errors.ts";
import { log } from "../log.ts";
import type { Live } from "../vaults/live.ts";
import type { Vaults } from "../vaults/vaults.ts";
import { rateLimit } from "./rate-limit.ts";

const READS_PER_MINUTE = 120;
const CALLS_PER_MINUTE = 30;
const LARGEST_BODY = 32 * 1024;
/** Proxies close connections that stay quiet for longer. */
const QUIET = 20_000;

const hex = (bytes: number) => z.string().regex(new RegExp(`^[0-9a-f]{${bytes * 2}}$`));

const Call = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("seal"),
    question: z.int().min(1).max(0xffff_ffff),
    signer: z.string().refine((text) => StrKey.isValidEd25519PublicKey(text)),
    hash: hex(32),
    signature: hex(64),
    locked: z.string().regex(/^[\x20-\x7e\n]{1,2048}$/),
  }),
  z.strictObject({
    type: z.literal("transaction"),
    transaction: z.base64().min(1).max(16_384),
  }),
]);

/** The web server. `visitor` tells visitors apart, so nobody can use up everyone's share. */
export function createApp(vaults: Vaults, live: Live, visitor: (c: Context) => string): Hono {
  const app = new Hono();
  // Everything here is public and there are no logins, so any page may ask.
  app.use(cors());
  app.get("/health", (c) => c.json({ ok: true }));
  app.use("/vaults/*", rateLimit(READS_PER_MINUTE, visitor));

  app.get("/vaults/:id", async (c) => c.json(await vaults.view(addressOf(c))));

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

  app.post(
    "/vaults/:id/calls",
    rateLimit(CALLS_PER_MINUTE, visitor),
    bodyLimit({
      maxSize: LARGEST_BODY,
      onError: (c) => fail(c, 413, "TooLarge", "This request is too large."),
    }),
    async (c) => {
      const request = Call.safeParse(await c.req.json().catch(() => null));
      if (!request.success) return fail(c, 400, "BadRequest", z.prettifyError(request.error));
      return c.json(await vaults.call(addressOf(c), request.data));
    },
  );

  app.notFound((c) => fail(c, 404, "NotFound", "There is nothing here."));
  app.onError((error, c) => {
    if (error instanceof NotAVault) return fail(c, 404, "NotAVault", error.message);
    if (error instanceof Refused) return fail(c, 409, error.code, error.message);
    log(`${c.req.method} ${c.req.path} failed`, error);
    if (error instanceof Unavailable) return fail(c, 503, "Unavailable", error.message);
    return fail(c, 502, "Unavailable", "Stellar can't be reached right now. Please try again.");
  });
  return app;
}

function addressOf(c: Context): string {
  const id = c.req.param("id") ?? "";
  if (!StrKey.isValidContract(id)) throw new NotAVault();
  return id;
}

function fail(
  c: Context,
  status: 400 | 404 | 409 | 413 | 502 | 503,
  code: string,
  message: string,
) {
  return c.json<ErrorReply>({ error: { code, message } }, status);
}
