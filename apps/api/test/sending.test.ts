import {
  Account,
  Asset,
  Keypair,
  nativeToScVal,
  Operation,
  StrKey,
  type Transaction,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Unavailable } from "../src/errors.ts";
import { FeeAccounts } from "../src/stellar/fee-accounts.ts";
import { Network, PASSPHRASE } from "../src/stellar/network.ts";
import { StellarSender } from "../src/stellar/sender.ts";
import { readSignedCall } from "../src/stellar/signed-call.ts";
import { VAULT } from "./stellar.ts";

const OTHER = StrKey.encodeContract(new Uint8Array(32).fill(8));
const ama = Keypair.random();
const nowish = () => Math.floor(Date.now() / 1000);

function build(operations: ReturnType<typeof Operation.payment>[], life = 60, fee = "100") {
  const builder = new TransactionBuilder(new Account(ama.publicKey(), "1"), {
    fee,
    networkPassphrase: PASSPHRASE,
  });
  for (const operation of operations) builder.addOperation(operation);
  const transaction = builder.setTimeout(life).build();
  transaction.sign(ama);
  return transaction;
}
const call = (contract: string, name: string) =>
  Operation.invokeContractFunction({
    contract,
    function: name,
    args: [nativeToScVal(1, { type: "u32" })],
  });
const pay = Operation.payment({ destination: OTHERS(), asset: Asset.native(), amount: "1" });
function OTHERS() {
  return Keypair.random().publicKey();
}

describe("readSignedCall", () => {
  const read = (transaction: { toXdr(): string }) =>
    readSignedCall(transaction.toXdr(), VAULT, nowish());

  it("accepts a signer asking a question", () => {
    const transaction = build([call(VAULT, "ask")]);
    expect(read(transaction).hash()).toEqual(transaction.hash());
  });

  it.each([
    ["a payment", build([pay])],
    ["a call to another contract", build([call(OTHER, "ask")])],
    ["another function of the vault", build([call(VAULT, "open")])],
    ["a second operation", build([call(VAULT, "ask"), pay])],
    ["a transaction that never expires", build([call(VAULT, "ask")], 0)],
    ["a transaction that is valid for hours", build([call(VAULT, "ask")], 3_600)],
    [
      "someone else's fee payment",
      TransactionBuilder.buildFeeBumpTransaction(
        ama,
        "200",
        build([call(VAULT, "ask")]),
        PASSPHRASE,
      ),
    ],
  ])("refuses to pay for %s", (_, transaction) => {
    expect(() => read(transaction)).toThrow(expect.objectContaining({ code: "NotAllowed" }));
  });

  it("refuses text that isn't a transaction, and one that came too late", () => {
    expect(() => readSignedCall("AAAA", VAULT, nowish())).toThrow(
      expect.objectContaining({ code: "NotATransaction" }),
    );
    const late = build([call(VAULT, "ask")], 60).toXdr();
    expect(() => readSignedCall(late, VAULT, nowish() + 61)).toThrow(
      expect.objectContaining({ code: "SignedTooLate" }),
    );
  });
});

describe("FeeAccounts", () => {
  it("never uses an account for two things at once", async () => {
    const accounts = new FeeAccounts(async () => Keypair.random(), 2);
    const busy = new Set<string>();
    const seen = new Set<string>();
    await Promise.all(
      Array.from({ length: 20 }, () =>
        accounts.use(async (account) => {
          const key = account.publicKey();
          expect(busy.has(key)).toBe(false);
          busy.add(key);
          seen.add(key);
          await new Promise((resolve) => setTimeout(resolve, 1));
          busy.delete(key);
        }),
      ),
    );
    expect(seen.size).toBe(2);
  });

  it("frees its place after a failure, and tries to make an account again", async () => {
    const create = vi.fn<() => Promise<Keypair>>().mockRejectedValueOnce(new Error("Friendbot"));
    create.mockImplementation(async () => Keypair.random());
    const accounts = new FeeAccounts(create, 1);
    await expect(accounts.use(async () => 1)).rejects.toThrow(Unavailable);
    await expect(accounts.use(() => Promise.reject(new Error("work")))).rejects.toThrow("work");
    expect(await accounts.use(async () => 2)).toBe(2);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("can make all its accounts ahead of time", async () => {
    const create = vi.fn(async () => Keypair.random());
    const accounts = new FeeAccounts(create, 3);
    await accounts.prepare();
    expect(create).toHaveBeenCalledTimes(3);
    await accounts.use(async () => {});
    expect(create).toHaveBeenCalledTimes(3);
  });

  it("turns people away rather than letting a queue grow forever", async () => {
    let free = () => {};
    const accounts = new FeeAccounts(async () => Keypair.random(), 1);
    const first = accounts.use(() => new Promise<void>((resolve) => (free = resolve)));
    const queue = Array.from({ length: 100 }, () => accounts.use(async () => {}));
    await expect(accounts.use(async () => {})).rejects.toThrow("Too many");
    free();
    await Promise.all([first, ...queue]);
  });
});

describe("StellarSender", () => {
  const seal = {
    signer: ama.publicKey(),
    hash: new Uint8Array(32),
    signature: new Uint8Array(64),
    locked: new Uint8Array(1),
  };
  const ok = { transactionData: {}, result: {} };
  const hashOf = (transaction: Transaction) => Buffer.from(transaction.hash()).toString("hex");
  const send = vi.fn();
  const get = vi.fn();
  let signed: Transaction;
  let simulation: unknown;
  let looks = 0;
  let sender: StellarSender;

  beforeEach(() => {
    send.mockReset().mockResolvedValue({ status: "PENDING" });
    get.mockReset().mockResolvedValue({ status: "SUCCESS" });
    signed = build([call(VAULT, "seal")], 30);
    simulation = ok;
    looks = 0;
    const network = {
      server: { sendTransaction: send, getTransaction: get },
      vault: () => ({
        seal: async () => {
          looks += 1;
          return { simulation, signed, sign: async () => {} };
        },
      }),
    };
    const accounts = new FeeAccounts(async () => Keypair.random(), 1);
    sender = new StellarSender(network as unknown as Network, accounts, 0);
  });

  it("waits until the transaction is final", async () => {
    get.mockResolvedValueOnce({ status: "NOT_FOUND", latestLedgerCloseTime: "0" });
    expect(await sender.seal(VAULT, 1, seal)).toBe(hashOf(signed));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("sends nothing the vault would refuse, and passes on the reason", async () => {
    simulation = { error: "HostError: Error(Contract, #23)\n\nEvent log" };
    await expect(sender.seal(VAULT, 1, seal)).rejects.toMatchObject({
      code: "SealingClosed",
      message: "Answers close 30 seconds before they open.",
    });
    simulation = { error: "HostError: Error(Crypto, InvalidInput)" };
    await expect(sender.seal(VAULT, 1, seal)).rejects.toMatchObject({ code: "WrongSignature" });
    simulation = { error: "HostError: Error(Budget, ExceededLimit) secret detail" };
    await expect(sender.seal(VAULT, 1, seal)).rejects.toMatchObject({
      code: "Failed",
      message: "Stellar refused this call in a test run.",
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps trying while Stellar is busy", async () => {
    send.mockResolvedValueOnce({ status: "TRY_AGAIN_LATER" });
    await sender.seal(VAULT, 1, seal);
    expect(send).toHaveBeenCalledTimes(2);
    expect(looks).toBe(1);
  });

  it("finds out what happened when the reply to sending is lost", async () => {
    send.mockRejectedValueOnce(new Error("socket closed"));
    get.mockRejectedValueOnce(new Error("socket closed"));
    expect(await sender.seal(VAULT, 1, seal)).toBe(hashOf(signed));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("looks again after being overtaken, but not forever", async () => {
    get.mockResolvedValueOnce({ status: "FAILED" });
    await sender.seal(VAULT, 1, seal);
    expect(looks).toBe(2);
    get.mockResolvedValue({ status: "FAILED" });
    await expect(sender.seal(VAULT, 1, seal)).rejects.toThrow("overtaken");
    expect(looks).toBe(4);
  });

  it("gives up only once the transaction can never be included", async () => {
    get.mockResolvedValueOnce({ status: "NOT_FOUND", latestLedgerCloseTime: String(nowish()) });
    get.mockResolvedValue({ status: "NOT_FOUND", latestLedgerCloseTime: String(nowish() + 31) });
    await expect(sender.seal(VAULT, 1, seal)).rejects.toThrow("never will");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("refuses a call that costs too much", async () => {
    signed = build([call(VAULT, "seal")], 30, "20000001");
    await expect(sender.seal(VAULT, 1, seal)).rejects.toMatchObject({ code: "TooExpensive" });
    expect(send).not.toHaveBeenCalled();
  });
});
