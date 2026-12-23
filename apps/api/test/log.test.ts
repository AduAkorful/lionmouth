import { expect, it, vi } from "vitest";

import { Refused, Unavailable } from "../src/errors.ts";
import { log } from "../src/log.ts";

it.each([
  ["nothing", undefined, "It failed"],
  ["an error", new Error("socket closed"), "It failed: socket closed"],
  ["a refusal", new Refused("AlreadySealed", "Too late."), "It failed: Too late. (AlreadySealed)"],
  ["a reply from Stellar", { code: -32603, message: "busy" }, "It failed: busy (-32603)"],
  [
    "an error with a cause",
    new Unavailable("No account.", { cause: new Error("Friendbot is down") }),
    "It failed: No account., because: Friendbot is down",
  ],
  ["something else", "text", "It failed: text"],
])("logs the reason for %s", (_, error, line) => {
  const print = vi.spyOn(console, "log").mockImplementation(() => {});
  log("It failed", error);
  expect(print.mock.calls[0]![0]).toMatch(/^\d{4}-\S+Z /);
  expect(print.mock.calls[0]![0].replace(/^\S+ /, "")).toBe(line);
  print.mockRestore();
});

it("shows only the start of an invite's id, and all of a transaction's hash", () => {
  const print = vi.spyOn(console, "log").mockImplementation(() => {});
  log(`GET /api/setups/${"0a1b2c3d".repeat(4)} and ${"0a1b2c3d".repeat(8)}`);
  expect(print.mock.calls[0]![0]).toContain(
    `GET /api/setups/0a1b2c3d... and ${"0a1b2c3d".repeat(8)}`,
  );
  print.mockRestore();
});
