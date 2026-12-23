import { StrKey } from "@stellar/stellar-sdk";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

import { fail } from "./reply.ts";

/** What someone sent isn't what this path takes. */
export class BadRequest extends Error {}

const LARGEST_BODY = 48 * 1024;

export const limitBody = bodyLimit({
  maxSize: LARGEST_BODY,
  onError: (c) => fail(c, 413, "TooLarge", "This request is too large."),
});

export const hex = (bytes: number) =>
  z
    .string()
    .regex(new RegExp(`^[0-9a-f]{${bytes * 2}}$`), "This must be hex, of the right length.");
export const wallet = z
  .string()
  .refine((text) => StrKey.isValidEd25519PublicKey(text), "This isn't a Stellar wallet.");

/** Checks only that a body has the right shape. What it says is up to whoever acts on it. */
export async function readBody<Body>(c: Context, shape: z.ZodType<Body>): Promise<Body> {
  return check(shape, await c.req.json().catch(() => null));
}

export function check<Value>(shape: z.ZodType<Value>, value: unknown): Value {
  const result = shape.safeParse(value);
  if (!result.success) throw new BadRequest(z.prettifyError(result.error));
  return result.data;
}
