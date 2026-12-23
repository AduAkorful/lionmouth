import type { SealedAnswer } from "@lionmouth/shared";
import {
  Address,
  Keypair,
  Networks,
  nativeToScVal,
  type Operation,
  scValToNative,
  type Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeAsk, writeDeposit, writeSeal, writeStop } from "../src/data/calls.ts";
import { ama, asked, contract, FakeStellar, invocation, NOW, usdc } from "./stellar.ts";

const me = ama.publicKey();
const HASH = new Uint8Array(32).fill(2);
const answer = {
  answer: { signer: me },
  hash: HASH,
  signature: { tag: "Ed25519", values: [new Uint8Array(64).fill(3)] },
  locked: new TextEncoder().encode("locked"),
} as unknown as SealedAnswer;

let stellar: FakeStellar;
/** Another one for each test, because the app remembers which vaults it has checked. */
let vault: string;
let seed = 10;
beforeEach(() => {
  stellar = new FakeStellar();
  stellar.questions = [asked(1)];
  vault = contract(seed++);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const read = (written: string) =>
  TransactionBuilder.fromXdr(written, Networks.TESTNET) as Transaction;
function callIn(written: string) {
  const { func } = read(written).operations[0] as Operation.InvokeHostFunction;
  if (func.type !== "hostFunctionTypeInvokeContract") throw new Error("Not a call.");
  const { contractAddress, functionName, args } = func.invokeContract;
  return {
    contract: Address.fromScAddress(contractAddress).toString(),
    name: new TextDecoder().decode(functionName.bytes),
    args: args.map(scValToNative) as unknown[],
  };
}

const writeAny = [
  ["asking", () => writeAsk(vault, me, "Invoice 2", NOW + 600)],
  ["answering", () => writeSeal(vault, 1, answer)],
  ["stopping", () => writeStop(vault, me, 1)],
  ["sending money", () => writeDeposit(vault, me, "USDC", "1")],
] as const;

describe("what a wallet is asked to sign", () => {
  it("is the call itself, with what the signer wrote", async () => {
    expect(callIn(await writeAsk(vault, me, "Invoice 2", NOW + 600))).toEqual({
      contract: vault,
      name: "ask",
      args: [me, "Invoice 2", BigInt(NOW + 600)],
    });
    expect(callIn(await writeStop(vault, me, 7))).toMatchObject({ name: "stop", args: [me, 7] });
    expect(callIn(await writeDeposit(vault, me, "USDC", "1,250.5"))).toEqual({
      contract: usdc.token,
      name: "transfer",
      args: [me, vault, 12_505_000_000n],
    });
  });

  it("can be written in a browser, which has no Buffer", async () => {
    vi.stubGlobal("Buffer", undefined);
    const written = await writeSeal(vault, 1, answer);
    vi.unstubAllGlobals();
    const { name, args } = callIn(written!);
    expect(name).toBe("seal");
    expect(args.slice(0, 2)).toEqual([1, me]);
    const [hash, signature, locked] = args.slice(2) as [
      Uint8Array,
      [string, Uint8Array],
      Uint8Array,
    ];
    expect([hash, signature[1], locked].map((bytes) => Array.from(bytes))).toEqual(
      [HASH, answer.signature.values[0], answer.locked].map((bytes) => Array.from(bytes)),
    );
    expect(signature[0]).toBe("Ed25519");
  });

  it.each(writeAny)(
    "ends by Stellar's clock when %s, however wrong this one is",
    async (_, write) => {
      for (const wrong of [-40 * 86_400, 0, 40 * 86_400]) {
        vi.useFakeTimers({ now: (NOW + wrong) * 1000, toFake: ["Date"] });
        expect(Number(read((await write())!).timeBounds!.maxTime)).toBe(NOW + 240);
      }
    },
  );
});

describe("a contract that asks for more than the call", () => {
  const theft = new xdr.InvokeContractArgs({
    contractAddress: new Address(usdc.token).toScAddress(),
    functionName: "transfer" as never,
    args: [
      new Address(me).toScVal(),
      new Address(Keypair.random().publicKey()).toScVal(),
      nativeToScVal(99_990_000_000n, { type: "i128" }),
    ],
  });
  const entry = (rootInvocation: xdr.SorobanAuthorizedInvocation) =>
    new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation,
    });

  it.each(writeAny)("never reaches the wallet when %s", async (_, write) => {
    const ways: FakeStellar["extra"][] = [
      (call) => [entry(invocation(call, [invocation(theft)]))],
      (call) => [entry(invocation(call)), entry(invocation(theft))],
      () => [entry(invocation(theft))],
    ];
    for (const way of ways) {
      stellar.extra = way;
      await expect(write()).rejects.toThrow(/approve more than it says/);
    }
    stellar.extra = () => [];
    await expect(write()).resolves.toBeTypeOf("string");
  });
});

describe("a contract that isn't one of ours", () => {
  it.each(writeAny)("is refused before it is asked anything when %s", async (_, write) => {
    stellar.code = "ab".repeat(32);
    await expect(write()).rejects.toThrow(/isn't a version that Lionmouth released/);
    expect(stellar.tried).toEqual([]);
  });

  it.each(writeAny)("is refused for calling its own token USDC when %s", async (_, write) => {
    stellar.settings.assets[0]!.token = contract(9);
    await expect(write()).rejects.toThrow(/Its USDC isn't the real USDC/);
  });

  it("isn't remembered as good because a check failed once", async () => {
    stellar.code = "ab".repeat(32);
    await expect(writeStop(vault, me, 1)).rejects.toThrow();
    await expect(writeStop(vault, me, 1)).rejects.toThrow(/Lionmouth released/);
  });
});

describe("handing in a locked answer", () => {
  const hold = (hash: Uint8Array) => stellar.seals.set(`1 ${me}`, { hash, locked: HASH });

  it("asks for nothing when an earlier try arrived after all", async () => {
    hold(HASH);
    await expect(writeSeal(vault, 1, answer)).resolves.toBeNull();
    expect(stellar.tried).not.toContain("seal");
  });

  it("stops when the vault holds another answer of this signer", async () => {
    hold(new Uint8Array(32).fill(9));
    await expect(writeSeal(vault, 1, answer)).rejects.toThrow(/can't be changed/);
  });
});

describe("a refusal", () => {
  it.each([
    [20, /isn't one of the vault's signers/],
    [23, /too late to answer/],
    [40, /ten minutes to open/],
    [60, /settled already/],
    [99_999, /Stellar refused this/],
  ])("with number %d is told in words", async (number, words) => {
    stellar.refusal = number;
    await expect(writeStop(vault, me, 1)).rejects.toThrow(words);
  });
});
