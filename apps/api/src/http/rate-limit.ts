import { isIPv6 } from "node:net";

import type { ErrorReply } from "@lionmouth/shared";
import type { Context, MiddlewareHandler } from "hono";

import { type Clock, clock } from "../vaults/vaults.ts";

export const MINUTE = 60;
export const HOUR = 3_600;
export const DAY = 86_400;

/** Lets each visitor make so many requests in each period, which is in seconds. */
export function rateLimit(
  most: number,
  period: number,
  visitor: (c: Context) => string,
  now: Clock = clock,
): MiddlewareHandler {
  let current = 0;
  const used = new Map<string, number>();
  return async (c, next) => {
    const time = now();
    if (Math.floor(time / period) !== current) {
      current = Math.floor(time / period);
      used.clear();
    }
    const who = visitor(c);
    const count = (used.get(who) ?? 0) + 1;
    used.set(who, count);
    if (count <= most) return next();
    const left = period - (time % period);
    const minutes = Math.ceil(left / MINUTE);
    c.header("Retry-After", String(left));
    const message = `That was a lot at once. Please wait ${minutes === 1 ? "a minute" : `${minutes} minutes`}.`;
    return c.json<ErrorReply>({ error: { code: "TooMany", message } }, 429);
  };
}

/**
 * Tells visitors apart by their address. Every home with IPv6 has more of them than it could ever use,
 * so there the first half counts, which is all that sets one home apart from the next.
 */
export function visitorAt(address: string): string {
  if (!isIPv6(address) || address.includes(".")) return address;
  const [start, end] = address.split("::").map((half) => half.split(":").filter(Boolean));
  const zeros = Array<string>(8 - start!.length - (end?.length ?? 0)).fill("0");
  return [...start!, ...zeros, ...(end ?? [])].slice(0, 4).join(":");
}
