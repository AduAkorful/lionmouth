import type { ErrorReply } from "@lionmouth/shared";
import type { Context } from "hono";

type FailureStatus = 400 | 403 | 404 | 409 | 413 | 502 | 503;

export function fail(c: Context, status: FailureStatus, code: string, message: string) {
  return c.json<ErrorReply>({ error: { code, message } }, status);
}
