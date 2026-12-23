/**
 * What a contract's functions take, as something a person can fill in.
 *
 * Every contract on Stellar carries a description of its own functions. This turns that description
 * into fields for a form, whatever the contract is.
 */
import type { contract, xdr } from "@stellar/stellar-sdk";

/** One value to fill in. */
export type Field =
  | { kind: "number"; type: NumberType; min: bigint; max: bigint }
  | { kind: "yes-no" }
  | { kind: "text" }
  /** A plain word: letters, digits and underscores. */
  | { kind: "word" }
  /** `length` is null if any number of bytes will do. */
  | { kind: "bytes"; length: number | null }
  | { kind: "address" }
  | { kind: "nothing" }
  /** Something that can also be left out. */
  | { kind: "maybe"; of: Field }
  | { kind: "list"; of: Field }
  | { kind: "pairs"; key: Field; value: Field }
  /** Several values that belong together. */
  | { kind: "group"; parts: Part[]; named: boolean }
  /** One of some numbers that have names. */
  | { kind: "choice"; cases: { name: string; value: number }[] }
  /** One of some names, each with values of its own. */
  | { kind: "variant"; cases: { name: string; parts: Part[] }[] }
  | { kind: "unsupported"; why: string };

export interface Part {
  name: string;
  /** What the contract's author says about it. */
  about: string;
  field: Field;
}

export interface ContractFunction {
  name: string;
  about: string;
  inputs: Part[];
}

const NUMBERS = {
  scSpecTypeU32: ["u32", 32, false],
  scSpecTypeI32: ["i32", 32, true],
  scSpecTypeU64: ["u64", 64, false],
  scSpecTypeI64: ["i64", 64, true],
  scSpecTypeTimepoint: ["timepoint", 64, false],
  scSpecTypeDuration: ["duration", 64, false],
  scSpecTypeU128: ["u128", 128, false],
  scSpecTypeI128: ["i128", 128, true],
  scSpecTypeU256: ["u256", 256, false],
  scSpecTypeI256: ["i256", 256, true],
} as const;

export type NumberType = (typeof NUMBERS)[keyof typeof NUMBERS][0];

/**
 * Every function that someone can call. The names that start with two underscores are for Stellar
 * itself, such as the one that runs when a contract is created.
 */
export function readFunctions(spec: contract.Spec): ContractFunction[] {
  const types = new Map<string, UserType>();
  for (const entry of spec.entries) {
    if (isUserType(entry)) types.set(entry.value.name.toString(), entry);
  }
  return spec
    .funcs()
    .map(({ name, doc, inputs }) => ({
      name: name.toString(),
      about: firstLines(doc.toString()),
      inputs: inputs.map((input) => ({
        name: input.name.toString(),
        about: firstLines(input.doc.toString()),
        field: fieldFor(input.type, types, []),
      })),
    }))
    .filter(({ name }) => !name.startsWith("__"));
}

/** The names a contract gave to its own errors, by number. */
export function readErrors(spec: contract.Spec): Map<number, { name: string; about: string }> {
  return new Map(
    spec
      .errorCases()
      .map(({ value, name, doc }) => [
        value,
        { name: name.toString(), about: firstLines(doc.toString()) },
      ]),
  );
}

type UserType = Extract<
  xdr.ScSpecEntry,
  { type: "scSpecEntryUdtStructV0" | "scSpecEntryUdtUnionV0" | "scSpecEntryUdtEnumV0" }
>;

function isUserType(entry: xdr.ScSpecEntry): entry is UserType {
  return (
    entry.type === "scSpecEntryUdtStructV0" ||
    entry.type === "scSpecEntryUdtUnionV0" ||
    entry.type === "scSpecEntryUdtEnumV0"
  );
}

/** `inside` are the contract's own types around this one, because a type can contain itself. */
function fieldFor(
  type: xdr.ScSpecTypeDef,
  types: ReadonlyMap<string, UserType>,
  inside: readonly string[],
): Field {
  const next = (type: xdr.ScSpecTypeDef) => fieldFor(type, types, inside);
  if (Object.hasOwn(NUMBERS, type.type)) {
    const [name, bits, signed] = NUMBERS[type.type as keyof typeof NUMBERS];
    const size = 1n << BigInt(signed ? bits - 1 : bits);
    return { kind: "number", type: name, min: signed ? -size : 0n, max: size - 1n };
  }
  switch (type.type) {
    case "scSpecTypeBool":
      return { kind: "yes-no" };
    case "scSpecTypeVoid":
      return { kind: "nothing" };
    case "scSpecTypeString":
      return { kind: "text" };
    case "scSpecTypeSymbol":
      return { kind: "word" };
    case "scSpecTypeBytes":
      return { kind: "bytes", length: null };
    case "scSpecTypeBytesN":
      return { kind: "bytes", length: type.bytesN.n };
    case "scSpecTypeAddress":
    case "scSpecTypeMuxedAddress":
      return { kind: "address" };
    case "scSpecTypeOption":
      return { kind: "maybe", of: next(type.option.valueType) };
    case "scSpecTypeVec":
      return { kind: "list", of: next(type.vec.elementType) };
    case "scSpecTypeMap": {
      const key = next(type.map.keyType);
      return SORTABLE.has(key.kind)
        ? { kind: "pairs", key, value: next(type.map.valueType) }
        : { kind: "unsupported", why: "it is a list with keys that have several parts" };
    }
    case "scSpecTypeTuple":
      return { kind: "group", named: false, parts: numbered(type.tuple.valueTypes.map(next)) };
    case "scSpecTypeUdt":
      return fieldForOwn(type.udt.name.toString(), types, inside);
    default:
      return { kind: "unsupported", why: "the contract doesn't say what it is" };
  }
}

/** The keys of a map have to be in order, and only these can be put in order simply. */
const SORTABLE: ReadonlySet<Field["kind"]> = new Set([
  "number",
  "text",
  "word",
  "bytes",
  "address",
  "choice",
]);

function fieldForOwn(
  name: string,
  types: ReadonlyMap<string, UserType>,
  inside: readonly string[],
): Field {
  const entry = types.get(name);
  if (!entry) return { kind: "unsupported", why: "the contract doesn't describe it" };
  if (inside.includes(name)) return { kind: "unsupported", why: "it can contain itself" };
  const next = (type: xdr.ScSpecTypeDef) => fieldFor(type, types, [...inside, name]);
  switch (entry.type) {
    case "scSpecEntryUdtStructV0": {
      const parts = entry.value.fields.map((field) => ({
        name: field.name.toString(),
        about: firstLines(field.doc.toString()),
        field: next(field.type),
      }));
      // Rust can also have a type whose parts only have numbers. That one is a list.
      const named = !parts.every(({ name }) => /^\d+$/.test(name));
      return { kind: "group", named, parts };
    }
    case "scSpecEntryUdtEnumV0":
      return {
        kind: "choice",
        cases: entry.value.cases.map(({ name, value }) => ({ name: name.toString(), value })),
      };
    case "scSpecEntryUdtUnionV0":
      return {
        kind: "variant",
        cases: entry.value.cases.map((one) => ({
          name: one.value.name.toString(),
          parts: one.type === "scSpecUdtUnionCaseTupleV0" ? numbered(one.value.type.map(next)) : [],
        })),
      };
  }
}

const numbered = (fields: Field[]): Part[] =>
  fields.map((field, index) => ({
    name: fields.length === 1 ? "" : `part ${index + 1}`,
    about: "",
    field,
  }));

const LONGEST = 200;

/** The start of what an author wrote. The rest is usually for whoever reads the code. */
function firstLines(text: string): string {
  const [first = ""] = text.trim().split(/\n\s*\n/);
  const line = first.replace(/\s+/g, " ");
  return line.length > LONGEST ? `${line.slice(0, LONGEST).replace(/\s\S*$/, "")}…` : line;
}
