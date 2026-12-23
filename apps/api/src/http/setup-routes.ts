import { type JoinRequest, QUANTUM_SAFE, type SetupTerms } from "@lionmouth/shared";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";

import type { Setups } from "../setups/setups.ts";
import { hex, limitBody, readBody, wallet } from "./request.ts";

const Terms: z.ZodType<SetupTerms> = z.strictObject({
  name: z.string(),
  signers: z.array(z.strictObject({ name: z.string(), wallet: z.string().nullable() })),
  needed: z.number(),
  wait: z.number(),
  assets: z.array(z.string()),
  payees: z.array(z.strictObject({ name: z.string(), wallet: z.string() })),
  contracts: z.array(z.strictObject({ name: z.string(), address: z.string() })),
});
const Proposal = z.strictObject({ terms: Terms });
const Join: z.ZodType<JoinRequest> = z.strictObject({
  seat: z.int().min(0),
  wallet,
  signature: hex(64),
  quantumSafe: z
    .strictObject({ key: hex(QUANTUM_SAFE.key), signature: hex(QUANTUM_SAFE.signature) })
    .nullable(),
});

/** Agreeing on a new vault, and creating it. */
export function setupRoutes(
  setups: Setups,
  limits: {
    changes: MiddlewareHandler;
    proposals: MiddlewareHandler;
    creations: MiddlewareHandler;
  },
): Hono {
  const app = new Hono();

  app.post("/setups", limits.proposals, limitBody, async (c) =>
    c.json(setups.propose((await readBody(c, Proposal)).terms), 201),
  );

  app.get("/setups/:id", (c) => c.json(setups.view(c.req.param("id"))));

  app.delete("/setups/:id", limits.changes, async (c) => {
    await setups.cancel(c.req.param("id"), ownerCodeOf(c));
    return c.body(null, 204);
  });

  app.post("/setups/:id/seats", limits.changes, limitBody, async (c) =>
    c.json(setups.join(c.req.param("id"), await readBody(c, Join))),
  );

  app.delete("/setups/:id/seats/:seat{\\d{1,3}}", limits.changes, async (c) =>
    c.json(await setups.freeSeat(c.req.param("id"), ownerCodeOf(c), Number(c.req.param("seat")))),
  );

  app.post("/setups/:id/vault", limits.creations, async (c) =>
    c.json(await setups.create(c.req.param("id"), ownerCodeOf(c))),
  );

  return app;
}

/** Empty if there is none, which is never anyone's code. */
function ownerCodeOf(c: Context): string {
  return /^Bearer (\S+)$/.exec(c.req.header("Authorization") ?? "")?.[1] ?? "";
}
