import { Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { type ContractFunction, readFunctions } from "../../src/calls/fields.ts";
import {
  blank,
  type Filled,
  fits,
  NotFilled,
  readNumber,
  toArguments,
} from "../../src/calls/values.ts";
import {
  bytes,
  list,
  makeChoice,
  makeFunction,
  makeStruct,
  makeVariant,
  map,
  maybe,
  own,
  specOf,
  tuple,
  type Type,
} from "./spec.ts";

const T = xdr.ScSpecTypeDef;
/** The first of some arguments, as the list or the map that it is. */
function firstIn(args: string) {
  const all = xdr.ScVal.fromXDR(args, "hex");
  const first = all.type === "scvVec" ? all.vec?.[0] : undefined;
  return {
    list: (first?.type === "scvVec" && first.vec) || [],
    map: (first?.type === "scvMap" && first.map) || [],
  };
}
const person = Keypair.random().publicKey();
const pool = StrKey.encodeContract(new Uint8Array(32).fill(7));
const ASSETS = [
  { code: "XLM", decimals: 7 },
  { code: "USDC", decimals: 7 },
];

const TYPES = [
  makeStruct("Limits", { daily: T.scSpecTypeI128(), note: maybe(T.scSpecTypeString()) }),
  makeStruct("Pair", { "0": T.scSpecTypeU32(), "1": T.scSpecTypeBool() }),
  makeStruct("Tree", { below: list(own("Tree")) }),
  makeChoice("Level", { Low: 1, High: 5 }),
  makeVariant("Rule", {
    Off: [],
    Upto: [T.scSpecTypeU64()],
    Between: [T.scSpecTypeU32(), own("Level")],
  }),
];

/** A contract with one function, `f`, that takes one value. */
function taking(type: Type) {
  const spec = specOf(...TYPES, makeFunction("f", { value: type }));
  const [{ inputs }] = readFunctions(spec) as [ContractFunction];
  return {
    field: inputs[0]!.field,
    ours: (filled: Filled) => Buffer.from(toArguments(inputs, [filled], ASSETS)).toString("hex"),
    /** The same value, written by Stellar's own library. */
    theirs: (value: unknown) =>
      Buffer.from(xdr.ScVal.scvVec([spec.nativeToScVal(value, type)]).toXDR()).toString("hex"),
  };
}

describe("what someone filled in", () => {
  it.each<[string, Type, Filled, unknown]>([
    ["a small number", T.scSpecTypeU32(), "1,250", 1250],
    ["a negative one", T.scSpecTypeI64(), "-5", -5n],
    ["a very large one", T.scSpecTypeU256(), `${2n ** 255n}`, 2n ** 255n],
    ["the smallest there is", T.scSpecTypeI128(), `${-(2n ** 127n)}`, -(2n ** 127n)],
    ["money", T.scSpecTypeI128(), "400 XLM", 4_000_000_000n],
    ["money in small letters", T.scSpecTypeU128(), "0.5 usdc", 5_000_000n],
    ["a yes", T.scSpecTypeBool(), "yes", true],
    ["a text", T.scSpecTypeString(), 'é "x"', 'é "x"'],
    ["a word", T.scSpecTypeSymbol(), "set_fee", "set_fee"],
    ["some bytes", T.scSpecTypeBytes(), "0xABcd", new Uint8Array([0xab, 0xcd])],
    ["no bytes", T.scSpecTypeBytes(), "", new Uint8Array()],
    ["a hash", bytes(2), "00ff", new Uint8Array([0, 255])],
    ["a person", T.scSpecTypeAddress(), ` ${person} `, person],
    ["a contract", T.scSpecTypeAddress(), pool, pool],
    ["something left out", maybe(T.scSpecTypeU32()), null, undefined],
    ["something not left out", maybe(T.scSpecTypeU32()), ["7"], 7],
    ["a list", list(T.scSpecTypeU32()), ["1", "2"], [1, 2]],
    ["values without names", tuple(T.scSpecTypeU32(), T.scSpecTypeBool()), ["1", "no"], [1, false]],
    ["values with names", own("Limits"), ["5", ["hello"]], { daily: 5n, note: "hello" }],
    ["values with numbers for names", own("Pair"), ["5", "yes"], [5, true]],
    ["a level", own("Level"), "High", 5],
    ["a rule without values", own("Rule"), ["Off"], { tag: "Off" }],
    ["a rule with one", own("Rule"), ["Upto", "9"], { tag: "Upto", values: [9n] }],
    ["a rule with more", own("Rule"), ["Between", "9", "Low"], { tag: "Between", values: [9, 1] }],
  ])("becomes %s, as Stellar's library writes it", (_, type, filled, value) => {
    const { field, ours, theirs } = taking(type);
    expect(fits(field, filled)).toBe(true);
    expect(ours(filled)).toBe(theirs(value));
  });

  it.each<[string, Type, [string, string], [unknown, unknown]]>([
    ["numbers", T.scSpecTypeU32(), ["300", "5"], [300, 5]],
    ["numbers below zero", T.scSpecTypeI128(), ["5", "-300"], [5n, -300n]],
    ["words", T.scSpecTypeSymbol(), ["b", "aa"], ["b", "aa"]],
    ["texts of different lengths", T.scSpecTypeString(), ["aa", "a"], ["aa", "a"]],
  ])("puts pairs in the order of their %s", (_, key, typed, keys) => {
    const { ours } = taking(map(key, T.scSpecTypeBool()));
    const [first, second] = typed;
    const backwards = ours([
      [first, "yes"],
      [second, "no"],
    ]);
    expect(
      ours([
        [second, "no"],
        [first, "yes"],
      ]),
    ).toBe(backwards);
    const { theirs } = taking(list(key));
    const inOrder = firstIn(theirs([keys[1], keys[0]])).list.map((one) => one.toXDR("hex"));
    expect(firstIn(backwards).map.map((entry) => entry.key.toXDR("hex"))).toEqual(inOrder);
  });

  it("can't have the same key twice", () => {
    const { ours } = taking(map(T.scSpecTypeU32(), T.scSpecTypeBool()));
    expect(() =>
      ours([
        ["5", "yes"],
        ["05", "no"],
      ]),
    ).toThrow(/same key twice/);
  });

  it.each<[string, Type, Filled, RegExp]>([
    ["nothing at all", T.scSpecTypeU32(), "", /Fill in value/],
    ["half of something", T.scSpecTypeU32(), "1.5", /whole number/],
    ["a misplaced comma", T.scSpecTypeU32(), "12,50", /whole number/],
    ["less than zero", T.scSpecTypeU32(), "-1", /less than zero/],
    ["too much", T.scSpecTypeU32(), "4294967296", /too large/],
    ["too little", T.scSpecTypeI32(), "-2147483649", /too small/],
    ["an asset the vault doesn't have", T.scSpecTypeI128(), "5 EURC", /whole number/],
    ["money where a number stands for something else", T.scSpecTypeU64(), "5 XLM", /whole number/],
    ["more decimals than the asset has", T.scSpecTypeI128(), "0.00000001 XLM", /whole number/],
    ["neither yes nor no", T.scSpecTypeBool(), "", /yes or no/],
    ["two words", T.scSpecTypeSymbol(), "set fee", /one word/],
    ["half a byte", T.scSpecTypeBytes(), "abc", /in pairs/],
    ["too few bytes", bytes(2), "00", /2 bytes/],
    ["half an address", T.scSpecTypeAddress(), person.slice(0, 20), /Stellar address/],
    ["a mistyped address", T.scSpecTypeAddress(), `${person.slice(0, -1)}!`, /Stellar address/],
    ["no level", own("Level"), "", /Pick one/],
    ["no rule", own("Rule"), [""], /Pick one/],
  ])("isn't taken when it is %s", (_, type, filled, words) => {
    expect(() => taking(type).ours(filled)).toThrow(words);
  });
});

describe("a problem deep inside", () => {
  it("leads to its own field", () => {
    const inputs = readFunctions(
      specOf(
        ...TYPES,
        makeFunction("f", { a: T.scSpecTypeU32(), b: list(own("Rule")), c: own("Limits") }),
      ),
    )[0]!.inputs;
    const problem = (...filled: Filled[]) => {
      try {
        toArguments(inputs, filled, ASSETS);
      } catch (error) {
        return error instanceof NotFilled ? error.at : error;
      }
      return null;
    };
    expect(problem("", [], ["1", null])).toEqual([0]);
    expect(problem("1", [["Off"], ["Between", "1", ""]], ["1", null])).toEqual([1, 1, 2]);
    expect(problem("1", [], ["", ["x"]])).toEqual([2, 0]);
    expect(problem("1", [], ["1", null])).toBeNull();
  });
});

describe("a form", () => {
  it("starts with something that fits, and doesn't keep what no longer does", () => {
    for (const type of [own("Rule"), own("Limits"), list(own("Pair")), maybe(T.scSpecTypeBool())]) {
      const { field } = taking(type);
      expect(fits(field, blank(field))).toBe(true);
    }
    const { field } = taking(own("Rule"));
    for (const old of [undefined, "Off", ["Gone"], ["Upto"], ["Upto", ["9"]], ["Off", "9"]]) {
      expect(fits(field, old)).toBe(false);
    }
  });

  it("says so where it can't ask for something", () => {
    for (const type of [
      own("Tree"),
      own("Nowhere"),
      T.scSpecTypeVal(),
      map(own("Limits"), T.scSpecTypeU32()),
    ]) {
      const { field } = taking(type);
      const kinds = JSON.stringify(field, (_, value: unknown) =>
        typeof value === "bigint" ? String(value) : value,
      );
      expect(kinds).toMatch(/unsupported/);
    }
  });

  it("leaves out what only Stellar itself can call", () => {
    const spec = specOf(
      makeFunction("__constructor", {}),
      makeFunction("pause", {}, "Stops it.\n\nLong."),
    );
    expect(readFunctions(spec)).toEqual([{ name: "pause", about: "Stops it.", inputs: [] }]);
  });
});

it("never reads a number as another one", () => {
  const type = { kind: "number", type: "i128", min: -(2n ** 127n), max: 2n ** 127n - 1n } as const;
  for (const text of ["1e9", "0x10", "١", "1 000", "--1", "+5", "1,00", "5 XLM XLM", "5XLM5"]) {
    expect(() => readNumber(type, text, "it", ASSETS)).toThrow(NotFilled);
  }
  expect(readNumber(type, "5XLM", "it", ASSETS)).toBe(50_000_000n);
});
