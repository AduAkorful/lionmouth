import { type AttackRequest, THEFT } from "@lionmouth/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";

import type { Games } from "../thief/games.ts";
import { limitBody, readBody } from "./request.ts";

const Attack: z.ZodType<AttackRequest> = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("bill"),
    to: z
      .array(
        z
          .int()
          .min(0)
          .max(THEFT.signers.length - 1),
      )
      .min(1)
      .refine((to) => new Set(to).size === to.length, "Name each signer once."),
  }),
  z.strictObject({ kind: z.literal("key") }),
  z.strictObject({ kind: z.literal("zero") }),
]);

/** Robbing a vault that is there for it. */
export function thiefRoutes(
  games: Games,
  limits: { games: MiddlewareHandler; attacks: MiddlewareHandler },
): Hono {
  const app = new Hono();

  app.post("/thief", limits.games, (c) => c.json(games.start(), 201));

  app.get("/thief/:id", (c) => c.json(games.view(c.req.param("id"))));

  app.post("/thief/:id/attacks", limits.attacks, limitBody, async (c) =>
    c.json(games.attack(c.req.param("id"), await readBody(c, Attack)), 201),
  );

  return app;
}
