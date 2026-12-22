import { describe, expect, it } from "vitest";

import { formatAmount, parseAmount } from "../src/index.js";

describe("formatAmount", () => {
  it.each([
    [50_000_000_000n, 7, "5,000"],
    [50_000_005n, 7, "5.0000005"],
    [5n, 7, "0.0000005"],
    [0n, 7, "0"],
    [1_234_567_850_000n, 6, "1,234,567.85"],
    [999n, 0, "999"],
    [1_000n, 0, "1,000"],
  ])("writes %s units with %s decimals as %s", (units, decimals, text) => {
    expect(formatAmount(units, decimals)).toBe(text);
  });

  it("refuses a negative amount", () => {
    expect(() => formatAmount(-1n, 7)).toThrow(RangeError);
  });
});

describe("parseAmount", () => {
  it.each([
    ["5000", 50_000_000_000n],
    ["5,000", 50_000_000_000n],
    [" 5,000.50 ", 50_005_000_000n],
    ["0.0000001", 1n],
    ["1,234,567", 12_345_670_000_000n],
  ])("reads %s", (text, units) => {
    expect(parseAmount(text, 7)).toBe(units);
  });

  it.each([
    "",
    "0",
    "0.00",
    "-5",
    "+5",
    "5e3",
    "5,00",
    "50,00",
    "5,0000",
    "1,23,456",
    ",500",
    "5.",
    ".5",
    "5 000",
    "5.000,00",
    "0.00000001",
    "five",
    "5,000 USDC",
    "٥",
  ])("refuses %j instead of guessing", (text) => {
    expect(parseAmount(text, 7)).toBeNull();
  });

  it("reads back everything formatAmount writes", () => {
    for (const decimals of [0, 2, 6, 7, 8, 18]) {
      for (let units = 1n; units < 10n ** 30n; units = units * 7n + 3n) {
        expect(parseAmount(formatAmount(units, decimals), decimals)).toBe(units);
      }
    }
  });
});
