/**
 * Puts a call into words, from the exact bytes the contract will be called with:
 *
 *     call set_fee with bps 200, reason "Lower fees"
 *
 * Every value is written in full. Anything this can't say is refused, never shortened, so nobody
 * signs a call whose words leave something out.
 *
 * The vault writes the same words with the same steps, in `contracts/vault/src/words.rs`. Both are
 * tested against `tests/vectors/calls.json`.
 */
import { bytesToHex } from "@noble/hashes/utils.js";
import { StrKey } from "@stellar/stellar-sdk";

/** The contract's own limits. */
const MAX_WORDS = 4_096;
const MAX_DEPTH = 12;
const MAX_ARGS = 2_048;
const MAX_HEAD = 1_024;
const MAX_SYMBOL = 32;

/** The numbers Stellar's own format uses for each kind of value. */
const KIND = {
  bool: 0,
  nothing: 1,
  u32: 3,
  i32: 4,
  u64: 5,
  i64: 6,
  time: 7,
  duration: 8,
  u128: 9,
  i128: 10,
  u256: 11,
  i256: 12,
  bytes: 13,
  text: 14,
  symbol: 15,
  list: 16,
  map: 17,
  address: 18,
} as const;

/** How many bytes each kind of number takes, and whether it can be negative. */
const NUMBERS: ReadonlyMap<number, readonly [bytes: number, signed: boolean]> = new Map([
  [KIND.u32, [4, false]],
  [KIND.i32, [4, true]],
  [KIND.u64, [8, false]],
  [KIND.time, [8, false]],
  [KIND.duration, [8, false]],
  [KIND.i64, [8, true]],
  [KIND.u128, [16, false]],
  [KIND.i128, [16, true]],
  [KIND.u256, [32, false]],
  [KIND.i256, [32, true]],
]);

/** This call can't be put into words, so the vault wouldn't take it. */
export class CantBeSaid extends RangeError {
  constructor(why: string) {
    super(`This call can't be put into words: ${why}.`);
  }
}

/** One value a function is called with. */
export interface Said {
  name: string;
  value: string;
}

/** Writes each value of a call. `args` is the list of them, in Stellar's own format. */
export function sayArguments(names: readonly string[], args: Uint8Array): Said[] {
  if (args.length > MAX_ARGS) throw new CantBeSaid("it has too much to say");
  const from = new Reader(args);
  if (from.list() !== names.length) throw new CantBeSaid("each value needs a name");
  const said = names.map((name) => ({ name, value: sayValue(from, 0) }));
  if (!from.isEmpty) throw new CantBeSaid("something comes after the last value");
  return said;
}

/** The whole call, as it stands in the sentence. */
export function sayCall(name: string, names: readonly string[], args: Uint8Array): string {
  if (![name, ...names].every(isSymbol)) throw new CantBeSaid("a name in it isn't a plain word");
  // The function's name and the list of the others, as the vault writes them.
  const head = [name, ...names].reduce((sum, name) => sum + 8 + filled(name.length), 24);
  if (head > MAX_HEAD) throw new CantBeSaid("it has too many names");
  const said = sayArguments(names, args).map(({ name, value }) => `${name} ${value}`);
  const words = `call ${name} with ${said.join(", ") || "nothing"}`;
  if (words.length > MAX_WORDS) throw new CantBeSaid("it has too much to say");
  return words;
}

/** A name in a contract's own code: letters, digits and underscores, so it needs no quotes. */
function isSymbol(name: string): boolean {
  return name.length <= MAX_SYMBOL && /^[A-Za-z0-9_]+$/.test(name);
}

function filled(length: number): number {
  return Math.ceil(length / 4) * 4;
}

/** What is left to read of a value in Stellar's own format. */
class Reader {
  #rest: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.#rest = bytes;
  }

  get isEmpty(): boolean {
    return this.#rest.length === 0;
  }

  take(count: number): Uint8Array {
    if (count > this.#rest.length) throw new CantBeSaid("it is cut short");
    const taken = this.#rest.subarray(0, count);
    this.#rest = this.#rest.subarray(count);
    return taken;
  }

  u32(): number {
    return Number(toNumber(this.take(4)));
  }

  expect(wanted: number): void {
    if (this.u32() !== wanted) throw new CantBeSaid("something else was expected");
  }

  /** Bytes with their length in front, filled up with zeros to a multiple of four. */
  bytes(): Uint8Array {
    const length = this.u32();
    const bytes = this.take(length);
    if (this.take(filled(length) - length).some((byte) => byte !== 0)) {
      throw new CantBeSaid("there is something where nothing should be");
    }
    return bytes;
  }

  /** The length of the list or map that follows. The format can also say that there is none. */
  length(): number {
    this.expect(1);
    return this.u32();
  }

  list(): number {
    this.expect(KIND.list);
    return this.length();
  }

  isSymbolNext(): boolean {
    return this.#rest.length >= 4 && toNumber(this.#rest.subarray(0, 4)) === BigInt(KIND.symbol);
  }

  symbol(): string {
    this.expect(KIND.symbol);
    const name = new TextDecoder().decode(this.bytes());
    if (!isSymbol(name)) throw new CantBeSaid("a name in it isn't a plain word");
    return name;
  }
}

function sayValue(from: Reader, depth: number): string {
  if (depth > MAX_DEPTH) throw new CantBeSaid("its lists are nested too deep");
  const kind = from.u32();
  const number = NUMBERS.get(kind);
  if (number) return sayNumber(from.take(number[0]), number[1]);
  switch (kind) {
    case KIND.bool: {
      const value = from.u32();
      if (value > 1) throw new CantBeSaid("a value is neither yes nor no");
      return value === 1 ? "yes" : "no";
    }
    case KIND.nothing:
      return "nothing";
    case KIND.bytes:
      return sayBytes(from.bytes());
    case KIND.text:
    case KIND.symbol:
      return sayText(from.bytes());
    case KIND.list:
      return `[${repeat(from.length(), () => sayValue(from, depth + 1))}]`;
    case KIND.map:
      return `{${repeat(from.length(), () => {
        // The parts of a contract's own types are named by symbols.
        const key = from.isSymbolNext() ? from.symbol() : sayValue(from, depth + 1);
        return `${key}: ${sayValue(from, depth + 1)}`;
      })}}`;
    case KIND.address:
      return sayAddress(from);
    default:
      throw new CantBeSaid("a contract can't be given this kind of value");
  }
}

/** One after the other, so a length that isn't true ends when there is nothing left to read. */
function repeat(count: number, say: () => string): string {
  const said: string[] = [];
  for (let i = 0; i < count; i += 1) said.push(say());
  return said.join(", ");
}

/**
 * A whole number with commas. A contract alone knows whether it stands for an amount, so it is never
 * given a decimal point.
 */
function sayNumber(bytes: Uint8Array, signed: boolean): string {
  const number = toNumber(bytes);
  const value = signed ? BigInt.asIntN(bytes.length * 8, number) : number;
  return value.toString().replace(/\B(?=(\d{3})+$)/g, ",");
}

function toNumber(bytes: Uint8Array): bigint {
  return bytes.reduce((number, byte) => (number << 8n) | BigInt(byte), 0n);
}

function sayBytes(bytes: Uint8Array): string {
  return bytes.length === 0 ? "empty bytes" : `hex ${bytesToHex(bytes)}`;
}

/**
 * Text goes in quotes. If it has a quote of its own, or anything a screen could show as something
 * else, it is written as hex instead.
 */
function sayText(text: Uint8Array): string {
  const plain = (byte: number) => byte >= 0x20 && byte <= 0x7e && byte !== 0x22 && byte !== 0x5c;
  return text.every(plain) ? `"${new TextDecoder().decode(text)}"` : `text in ${sayBytes(text)}`;
}

/** An address as Stellar writes it. The kinds that only exist inside the network are refused. */
function sayAddress(from: Reader): string {
  switch (from.u32()) {
    case 0:
      from.expect(0);
      return StrKey.encodeEd25519PublicKey(from.take(32));
    case 1:
      return StrKey.encodeContract(from.take(32));
    case 2: {
      const [id, key] = [from.take(8), from.take(32)];
      return StrKey.encodeMed25519PublicKey(new Uint8Array([...key, ...id]));
    }
    default:
      throw new CantBeSaid("it has an address that only exists inside the network");
  }
}
