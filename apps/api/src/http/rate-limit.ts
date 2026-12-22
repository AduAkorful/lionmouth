import type { Context, MiddlewareHandler } from "hono";

import { type Clock, clock } from "../vaults/vaults.ts";

/** Lets each visitor make so many requests a minute. */
export function rateLimit(
  perMinute: number,
  visitor: (c: Context) => string,
  now: Clock = clock,
): MiddlewareHandler {
  let minute = 0;
  const used = new Map<string, number>();
  return async (c, next) => {
    const current = Math.floor(now() / 60);
    if (current !== minute) {
      minute = current;
      used.clear();
    }
    const who = visitor(c);
    const count = (used.get(who) ?? 0) + 1;
    used.set(who, count);
    if (count <= perMinute) return next();
    c.header("Retry-After", String(60 - (now() % 60)));
    return c.json({ error: { code: "TooMany", message: "Please wait a minute." } }, 429);
  };
}
