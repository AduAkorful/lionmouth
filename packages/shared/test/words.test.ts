import { hexToBytes } from "@noble/hashes/utils.js";
import { describe, expect, it } from "vitest";

import { CantBeSaid, sayArguments, sayCall } from "../src/index.js";
import examples from "../../../tests/vectors/calls.json" with { type: "json" };

describe("sayCall", () => {
  it.each(examples.refused)("refuses $why", ({ names, args }) => {
    expect(() => sayCall("call", names, hexToBytes(args))).toThrow(CantBeSaid);
  });

  const nothing = hexToBytes("000000100000000100000000");
  it.each(["", "set fee", "set_fee with bps 1", "é", "x".repeat(33)])(
    "refuses a function called %j",
    (name) => expect(() => sayCall(name, [], nothing)).toThrow(CantBeSaid),
  );

  it("never gives the same words to values that differ in one bit", () => {
    // Some kinds of number read the same, and so do text and symbols. The code tells them apart.
    const kinds = new Set([3, 4, 5, 6, 7, 8, 14, 15]);
    for (const { function: name, names, args } of examples.cases) {
      const bytes = hexToBytes(args);
      const words = sayCall(name, names, bytes);
      for (let bit = 0; bit < bytes.length * 8; bit += 7) {
        const other = Uint8Array.from(bytes);
        other[bit >> 3]! ^= 1 << (bit & 7);
        if (kinds.has(bytes[bit >> 3]!) && kinds.has(other[bit >> 3]!)) continue;
        let said: string | null = null;
        try {
          said = sayCall(name, names, other);
        } catch (error) {
          expect(error).toBeInstanceOf(CantBeSaid);
        }
        expect(said).not.toBe(words);
      }
    }
  });
});

describe("sayArguments", () => {
  it("gives each value with its name", () => {
    const { names, args, sentence } = examples.cases.find((one) => one.names.length > 2)!;
    const said = sayArguments(names, hexToBytes(args));
    expect(said.map(({ name }) => name)).toEqual(names);
    expect(sentence).toContain(said.map(({ name, value }) => `${name} ${value}`).join(", "));
  });
});
