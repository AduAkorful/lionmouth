import { ECDH } from "node:crypto";

import type { RemindersRequest } from "@lionmouth/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";

import { CURVE, POINT, SECRET } from "../reminders/push.ts";
import type { Reminders } from "../reminders/reminders.ts";
import { limitBody, readBody, wallet } from "./request.ts";

const LONGEST_ADDRESS = 1_024;

const base64url = (bytes: number) =>
  z
    .string()
    .regex(/^[\w-]+$/, "This must be base64url.")
    .refine((text) => Buffer.from(text, "base64url").length === bytes, "It has the wrong length.");

/** A point that isn't on the curve would fail only once there is something to send. */
function isPoint(text: string): boolean {
  try {
    ECDH.convertKey(text, CURVE, "base64url");
    return true;
  } catch {
    return false;
  }
}

const Request: z.ZodType<RemindersRequest> = z.strictObject({
  wallet,
  device: z.strictObject({
    endpoint: z.url().max(LONGEST_ADDRESS),
    p256dh: base64url(POINT).refine(isPoint, "This isn't a key."),
    auth: base64url(SECRET),
  }),
  on: z.boolean(),
});

/** Turning reminders on and off. */
export function reminderRoutes(reminders: Reminders, limitChanges: MiddlewareHandler): Hono {
  const app = new Hono();
  app.put("/reminders", limitChanges, limitBody, async (c) => {
    await reminders.set(await readBody(c, Request));
    return c.body(null, 204);
  });
  return app;
}
