/** Turns what someone filled in into the exact values a contract is called with. */
import { parseAmount } from "@lionmouth/shared";
import { Address, nativeToScVal, StrKey, xdr } from "@stellar/stellar-sdk";

import { fromHex } from "../data/hex.ts";
import type { Field, Part } from "./fields.ts";

/**
 * What stands in a field. A list for whatever has several values, text for everything else, and null
 * for something that is left out. It is kept as JSON while someone types.
 */
export type Filled = string | null | Filled[];

/** The vault's own assets, so an amount can be written as people know it. */
export type Assets = readonly { code: string; decimals: number }[];

/** Something is missing or can't be right. `at` leads to the field, one number for each level. */
export class NotFilled extends Error {
  readonly at: readonly number[];

  constructor(says: string, at: readonly number[] = []) {
    super(says);
    this.at = at;
  }
}

/** An empty field. */
export function blank(field: Field): Filled {
  switch (field.kind) {
    case "maybe":
      return null;
    case "list":
    case "pairs":
      return [];
    case "group":
      return field.parts.map((part) => blank(part.field));
    case "variant":
      return [""];
    default:
      return "";
  }
}

/** Whether this can stand in this field. A contract may have changed since someone began to type. */
export function fits(field: Field, filled: Filled | undefined): filled is Filled {
  const all = (parts: readonly Part[], list: readonly Filled[]) =>
    list.length === parts.length && parts.every((part, i) => fits(part.field, list[i]));
  switch (field.kind) {
    case "maybe":
      return filled === null || (Array.isArray(filled) && fits(field.of, filled[0]));
    case "list":
      return Array.isArray(filled) && filled.every((one) => fits(field.of, one));
    case "pairs":
      return (
        Array.isArray(filled) &&
        filled.every(
          (pair) => Array.isArray(pair) && fits(field.key, pair[0]) && fits(field.value, pair[1]),
        )
      );
    case "group":
      return Array.isArray(filled) && all(field.parts, filled);
    case "variant": {
      if (!Array.isArray(filled)) return false;
      const [name, ...values] = filled;
      const one = field.cases.find((one) => one.name === name);
      return one ? all(one.parts, values) : name === "" && values.length === 0;
    }
    default:
      return typeof filled === "string";
  }
}

/** The arguments of a call. Throws `NotFilled` for the first one that can't be used. */
export function toArguments(
  inputs: readonly Part[],
  filled: readonly Filled[],
  assets: Assets,
): Uint8Array {
  return xdr.ScVal.scvVec(partsOf(inputs, filled, assets)).toXDR();
}

function partsOf(parts: readonly Part[], filled: readonly Filled[], assets: Assets, first = 0) {
  return parts.map(({ name, field }, index) =>
    inside(first + index, () => toValue(field, filled[index], name || "This", assets)),
  );
}

/** Notes where a problem is, on its way out. */
function inside<T>(index: number, make: () => T): T {
  try {
    return make();
  } catch (error) {
    if (error instanceof NotFilled) throw new NotFilled(error.message, [index, ...error.at]);
    throw error;
  }
}

/** `name` is what the contract calls this value, or the nearest one around it that has a name. */
function toValue(
  field: Field,
  filled: Filled | undefined,
  name: string,
  assets: Assets,
): xdr.ScVal {
  const text = typeof filled === "string" ? filled : "";
  const list = Array.isArray(filled) ? filled : [];
  switch (field.kind) {
    case "number":
      return nativeToScVal(readNumber(field, text, name, assets), { type: field.type });
    case "yes-no":
      if (text !== "yes" && text !== "no") throw new NotFilled(`Pick yes or no for ${name}.`);
      return xdr.ScVal.scvBool(text === "yes");
    case "text":
      return xdr.ScVal.scvString(new TextEncoder().encode(text));
    case "word":
      if (!/^\w{1,32}$/.test(text)) {
        throw new NotFilled(
          `${name} has to be one word of up to 32 letters, digits and underscores.`,
        );
      }
      return xdr.ScVal.scvSymbol(text);
    case "bytes":
      return xdr.ScVal.scvBytes(readBytes(text, field.length, name));
    case "address":
      return readAddress(text, name);
    case "nothing":
      return xdr.ScVal.scvVoid();
    case "maybe":
      return filled === null
        ? xdr.ScVal.scvVoid()
        : inside(0, () => toValue(field.of, list[0], name, assets));
    case "list":
      return xdr.ScVal.scvVec(
        list.map((one, i) => inside(i, () => toValue(field.of, one, name, assets))),
      );
    case "pairs":
      return toMap(
        list.map((pair, i) =>
          inside(i, () => {
            const [key, value] = Array.isArray(pair) ? pair : [];
            return new xdr.ScMapEntry({
              key: inside(0, () => toValue(field.key, key, name, assets)),
              val: inside(1, () => toValue(field.value, value, name, assets)),
            });
          }),
        ),
        name,
      );
    case "group": {
      const values = partsOf(field.parts, list, assets);
      if (!field.named) return xdr.ScVal.scvVec(values);
      return toMap(
        field.parts.map(
          (part, i) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(part.name), val: values[i]! }),
        ),
        name,
      );
    }
    case "choice": {
      const one = field.cases.find((one) => one.name === text);
      if (!one) throw new NotFilled(`Pick one for ${name}.`);
      return xdr.ScVal.scvU32(one.value);
    }
    case "variant": {
      const one = field.cases.find((one) => one.name === list[0]);
      if (!one) throw new NotFilled(`Pick one for ${name}.`);
      const values = partsOf(
        one.parts.map((part) => ({ ...part, name: part.name || name })),
        list.slice(1),
        assets,
        1,
      );
      return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(one.name), ...values]);
    }
    case "unsupported":
      throw new NotFilled(`${name} can't be filled in here: ${field.why}.`);
  }
}

/**
 * A whole number, with or without commas. Where a contract counts money, it does so in the smallest
 * unit, so "400 XLM" is understood as well and turned into that.
 */
export function readNumber(
  { type, min, max }: Extract<Field, { kind: "number" }>,
  text: string,
  name: string,
  assets: Assets,
): bigint {
  const tidy = text.trim();
  if (!tidy) throw new NotFilled(`Fill in ${name}.`);
  const [, amount, code] = /^([\d.,]+) ?([A-Za-z]\w*)$/.exec(tidy) ?? [];
  const asset = assets.find((asset) => asset.code === code?.toUpperCase());
  const units = asset && canBeMoney(type) ? parseAmount(amount!, asset.decimals) : null;
  const whole = /^-?(\d+|\d{1,3}(,\d{3})+)$/.test(tidy) ? BigInt(tidy.replaceAll(",", "")) : units;
  if (whole === null) {
    throw new NotFilled(`${name} has to be a whole number, such as 1,250.`);
  }
  if (whole < min || whole > max) {
    throw new NotFilled(
      min === 0n && whole < 0n
        ? `${name} can't be less than zero.`
        : `${name} is too ${whole < min ? "small" : "large"} for this contract.`,
    );
  }
  return whole;
}

/** Whether contracts count money in this kind of number. */
export const canBeMoney = (type: string): boolean => type === "i128" || type === "u128";

function readBytes(text: string, length: number | null, name: string): Uint8Array {
  const digits = text.trim().replace(/^0x/i, "").toLowerCase();
  const right = /^([0-9a-f]{2})*$/.test(digits);
  if (length !== null && (!right || digits.length !== 2 * length)) {
    throw new NotFilled(
      `${name} has to be ${length} bytes, written as ${2 * length} digits from 0 to 9 and a to f.`,
    );
  }
  if (!right) throw new NotFilled(`${name} has to be written in pairs of 0 to 9 and a to f.`);
  return fromHex(digits);
}

function readAddress(text: string, name: string): xdr.ScVal {
  const address = text.trim();
  if (!address) throw new NotFilled(`Fill in ${name}.`);
  if (!StrKey.isValidEd25519PublicKey(address) && !StrKey.isValidContract(address)) {
    throw new NotFilled(`${name} has to be a Stellar address. It starts with G or C.`);
  }
  return new Address(address).toScVal();
}

/** Stellar refuses a map whose keys aren't in order, or that has the same one twice. */
function toMap(entries: xdr.ScMapEntry[], name: string): xdr.ScVal {
  const sorted = [...entries].sort((a, b) => compare(a.key, b.key));
  if (sorted.some((entry, i) => i > 0 && compare(sorted[i - 1]!.key, entry.key) === 0)) {
    throw new NotFilled(`${name} has the same key twice.`);
  }
  return xdr.ScVal.scvMap(sorted);
}

/** The order Stellar keeps keys of one kind in: numbers by size, everything else byte by byte. */
function compare(a: xdr.ScVal, b: xdr.ScVal): number {
  const [one, other] = [sizeOf(a), sizeOf(b)];
  if (one !== null && other !== null) return one < other ? -1 : one > other ? 1 : 0;
  const [left, right] = [bytesIn(a), bytesIn(b)];
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    if (left[i] !== right[i]) return left[i]! - right[i]!;
  }
  return left.length - right.length;
}

const SIGNED: ReadonlySet<string> = new Set(["scvI32", "scvI64", "scvI128", "scvI256"]);
const UNSIGNED: ReadonlySet<string> = new Set([
  "scvU32",
  "scvU64",
  "scvTimepoint",
  "scvDuration",
  "scvU128",
  "scvU256",
]);

function sizeOf(value: xdr.ScVal): bigint | null {
  const signed = SIGNED.has(value.type);
  if (!signed && !UNSIGNED.has(value.type)) return null;
  // Four bytes say which kind of number it is, and the rest is the number.
  const bytes = value.toXDR().subarray(4);
  const number = bytes.reduce((number, byte) => (number << 8n) | BigInt(byte), 0n);
  return signed ? BigInt.asIntN(bytes.length * 8, number) : number;
}

/** What is in some text or bytes, without the length in front, or else a whole address. */
function bytesIn(value: xdr.ScVal): Uint8Array {
  const all = value.toXDR();
  if (value.type === "scvAddress") return all;
  const length = new DataView(all.buffer, all.byteOffset).getUint32(4);
  return all.subarray(8, 8 + length);
}
