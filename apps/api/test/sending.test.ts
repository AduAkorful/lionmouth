import {
  Account,
  Address,
  Asset,
  Keypair,
  nativeToScVal,
  Operation,
  type rpc,
  SorobanDataBuilder,
  StrKey,
  type FeeBumpTransaction,
  type Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Unavailable } from "../src/errors.ts";
import { FeeAccounts } from "../src/stellar/fee-accounts.ts";
import { Network, PASSPHRASE } from "../src/stellar/network.ts";
import { StellarSender } from "../src/stellar/sender.ts";
import { readSignedCall } from "../src/stellar/signed-call.ts";
import { VAULT } from "./stellar.ts";

const CODE = "ab".repeat(32);
const MAX_FEE = 20_000_000n;
const OTHER = StrKey.encodeContract(new Uint8Array(32).fill(8));
const TOKEN = StrKey.encodeContract(new Uint8Array(32).fill(9));
const ama = Keypair.random();
/** What Stellar's servers tell about an error in a test run. */
const told = (error: xdr.ScError) =>
  ({
    event: {
      contractId: null,
      body: { value: { topics: [xdr.ScVal.scvSymbol("error"), xdr.ScVal.scvError(error)] } },
    },
  }) as unknown as xdr.DiagnosticEvent;
const refused = (error: string, ...events: xdr.DiagnosticEvent[]) => ({ error, events });
const nowish = () => Math.floor(Date.now() / 1000);

function build(
  operations: ReturnType<typeof Operation.payment>[],
  life = 60,
  fee = "100",
  who = ama,
) {
  const builder = new TransactionBuilder(new Account(who.publicKey(), "1"), {
    fee,
    networkPassphrase: PASSPHRASE,
  });
  for (const operation of operations) builder.addOperation(operation);
  const transaction = builder.setTimeout(life).build();
  transaction.sign(who);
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
    readSignedCall(transaction.toXdr(), VAULT, [TOKEN], nowish());
  const amount = (units: bigint) => nativeToScVal(units, { type: "i128" });
  const transfer = (contract: string, from: string, to: string, units = 1n, name = "transfer") =>
    build([
      Operation.invokeContractFunction({
        contract,
        function: name,
        args: [new Address(from).toScVal(), new Address(to).toScVal(), amount(units)],
      }),
    ]);
  const me = ama.publicKey();

  it("accepts a signer's own calls, and knows which question they are about", () => {
    const [u32, wallet] = [nativeToScVal(7, { type: "u32" }), new Address(me).toScVal()];
    for (const [name, args, question] of [
      ["ask", [wallet, nativeToScVal("Rent"), nativeToScVal(9n, { type: "u64" })], null],
      ["seal", [u32, wallet], 7],
      ["stop", [wallet, u32], 7],
      ["stop", [wallet, wallet], null],
      ["stop", [], null],
    ] as const) {
      const transaction = build([
        Operation.invokeContractFunction({ contract: VAULT, function: name, args: [...args] }),
      ]);
      const signed = read(transaction);
      expect(signed.transaction.hash()).toEqual(transaction.hash());
      expect(signed.question, name).toBe(question);
    }
  });

  it("accepts adding one of the vault's own assets to it", () => {
    expect(read(transfer(TOKEN, me, VAULT)).question).toBeNull();
  });

  it.each([
    ["another token", transfer(OTHER, me, VAULT)],
    ["a transfer to someone else", transfer(TOKEN, me, OTHER)],
    ["someone else's money", transfer(TOKEN, OTHERS(), VAULT)],
    ["the vault's own money", transfer(TOKEN, VAULT, VAULT)],
    ["nothing at all", transfer(TOKEN, me, VAULT, 0n)],
    ["less than nothing", transfer(TOKEN, me, VAULT, -1n)],
    ["another function of the token", transfer(TOKEN, me, VAULT, 1n, "approve")],
    ["a call to the vault that only looks like a transfer", transfer(VAULT, me, VAULT)],
  ])("refuses to pay for adding %s", (_, transaction) => {
    expect(() => read(transaction)).toThrow(expect.objectContaining({ code: "NotAllowed" }));
  });

  it.each([
    ["ledgers", { ledgerbounds: { minLedger: 0, maxLedger: 5 } }],
    ["the account's number", { minAccountSequence: "1" }],
    ["the account's age", { minAccountSequenceAge: 60n }],
    ["the account's pace", { minAccountSequenceLedgerGap: 5 }],
    ["more signatures", { extraSigners: [me] }],
  ])("refuses a transaction that also depends on %s", (_, conditions) => {
    const transaction = new TransactionBuilder(new Account(me, "1"), {
      fee: "100",
      networkPassphrase: PASSPHRASE,
      ...conditions,
    })
      .addOperation(call(VAULT, "ask"))
      .setTimeout(60)
      .build();
    expect(() => read(transaction)).toThrow("no other conditions");
  });

  it.each([
    ["a payment", build([pay])],
    ["a call to another contract", build([call(OTHER, "seal")])],
    ["opening a question", build([call(VAULT, "open")])],
    ["running a payment", build([call(VAULT, "run")])],
    ["a second operation", build([call(VAULT, "seal"), pay])],
    ["a second call", build([call(VAULT, "seal"), call(VAULT, "seal")])],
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

  it("refuses text that isn't a transaction", () => {
    expect(() => readSignedCall("AAAA", VAULT, [TOKEN], nowish())).toThrow(
      expect.objectContaining({ code: "NotATransaction" }),
    );
  });
});

describe("FeeAccounts", () => {
  const rich = async () => 1_000n;

  it("never uses an account for two things at once", async () => {
    const accounts = new FeeAccounts(async () => Keypair.random(), rich, 2);
    const busy = new Set<string>();
    const seen = new Set<string>();
    await Promise.all(
      Array.from({ length: 20 }, () =>
        accounts.use(1n, async (account) => {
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
    const accounts = new FeeAccounts(create, rich, 1);
    await expect(accounts.use(1n, async () => 1)).rejects.toThrow(Unavailable);
    await expect(accounts.use(1n, () => Promise.reject(new Error("work")))).rejects.toThrow("work");
    expect(await accounts.use(1n, async () => 2)).toBe(2);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("keeps an account that is running low if it can't get a new one", async () => {
    const create = vi.fn(async () => Keypair.random());
    const accounts = new FeeAccounts(create, async () => 5n, 1);
    const use = (most: bigint) => accounts.use(most, async (account) => account.publicKey());
    const first = await use(5n);
    create.mockRejectedValue(new Error("Friendbot"));
    expect(await use(6n)).toBe(first);
    expect(await use(5n)).toBe(first);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("lets one account pay for many others at once, as far as its money goes", async () => {
    const create = vi.fn(async () => Keypair.random());
    const accounts = new FeeAccounts(create, async () => 100n, 1);
    const finish: (() => void)[] = [];
    const share = () =>
      accounts.share(40n, async (account) => {
        await new Promise<void>((resolve) => finish.push(resolve));
        return account.publicKey();
      });
    const calls = [share(), share(), share()];
    await vi.waitFor(() => expect(finish).toHaveLength(3));
    // None of them is in the way of our own.
    const own = await accounts.use(1n, async (account) => account.publicKey());
    for (const done of finish) done();
    const [first, second, third] = await Promise.all(calls);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
    expect([first, third]).not.toContain(own);
    expect(create).toHaveBeenCalledTimes(3);
    // Whatever was set aside for a call is free again once that call is over.
    for (const place of [3, 4, 5]) {
      const later = share();
      await vi.waitFor(() => expect(finish).toHaveLength(place + 1));
      finish[place]!();
      expect(await later).toBe(third);
    }
  });

  it("doesn't pay for more than so many others at once", async () => {
    const accounts = new FeeAccounts(async () => Keypair.random(), rich, 1);
    const never = () => accounts.share(0n, () => new Promise(() => {}));
    for (let i = 0; i < 100; i += 1) void never();
    await expect(never()).rejects.toThrow("Too many");
  });

  it("can make all its accounts ahead of time", async () => {
    const create = vi.fn(async () => Keypair.random());
    const accounts = new FeeAccounts(create, rich, 3);
    await accounts.prepare();
    expect(create).toHaveBeenCalledTimes(4);
    await accounts.use(1n, async () => {});
    await accounts.share(1n, async () => {});
    expect(create).toHaveBeenCalledTimes(4);
  });

  it("replaces an account that can't pay as much as this may cost", async () => {
    const poor = new Set<string>();
    const create = vi.fn(async () => Keypair.random());
    const accounts = new FeeAccounts(
      create,
      async (key) => (poor.has(key.publicKey()) ? 9n : 10n),
      1,
    );
    const use = () => accounts.use(10n, async (account) => account.publicKey());
    const first = await use();
    expect(await use()).toBe(first);
    poor.add(first);
    const second = await use();
    expect(second).not.toBe(first);
    expect(await use()).toBe(second);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("turns people away rather than letting a queue grow forever", async () => {
    let free = () => {};
    const accounts = new FeeAccounts(async () => Keypair.random(), rich, 1);
    const first = accounts.use(0n, () => new Promise<void>((resolve) => (free = resolve)));
    const queue = Array.from({ length: 100 }, () => accounts.use(0n, async () => {}));
    await expect(accounts.use(0n, async () => {})).rejects.toThrow("Too many");
    free();
    await Promise.all([first, ...queue]);
  });
});

const hashOf = (transaction: Transaction | FeeBumpTransaction) =>
  Buffer.from(transaction.hash()).toString("hex");
/** Whoever pays for a transaction has to have signed it. */
function expectSigned(transaction: Transaction | FeeBumpTransaction): void {
  const payer = "feeSource" in transaction ? transaction.feeSource : transaction.source;
  const [signature] = transaction.signatures;
  expect(transaction.signatures).toHaveLength(1);
  expect(Keypair.fromPublicKey(payer).verify(transaction.hash(), signature!.signature)).toBe(true);
}
const rejected = (error: string) => ({ error }) as rpc.Api.SimulateTransactionErrorResponse;

function startSender(network: object, maxFee = MAX_FEE): StellarSender {
  const accounts = new FeeAccounts(
    async () => Keypair.random(),
    async () => 10n * maxFee,
    2,
  );
  return new StellarSender(network as Network, accounts, CODE, maxFee, 0);
}

describe("StellarSender", () => {
  /** What Stellar answers when a call would work, and what it asks for that, in stroops. */
  const costing = (fee: number) => ({
    _parsed: true,
    transactionData: new SorobanDataBuilder().setResourceFee(fee),
    result: { auth: [], retval: new Address(OTHER).toScVal() },
  });
  /** Two operations' worth of being included: the call, and paying for it. */
  const INCLUDED = 20_000;
  const NEW_VAULT = {
    name: "Studio money",
    signers: [],
    rules: { needed: 2, wait: 60n },
    assets: [],
    payees: [],
    contracts: [],
  };
  const send = vi.fn();
  const get = vi.fn();
  const newVault = vi.fn();
  let draft: Transaction;
  let simulation: unknown;
  let looks = 0;
  let network: object;
  let sender: StellarSender;
  const lastSent = () => send.mock.lastCall![0] as FeeBumpTransaction;
  const sent = () => ({ transaction: hashOf(lastSent()), ledger: 77 });

  beforeEach(() => {
    send.mockReset().mockResolvedValue({ status: "PENDING" });
    get.mockReset().mockImplementation(async () => ({
      status: "SUCCESS",
      ledger: 77,
      envelopeXdr: lastSent().toEnvelope(),
    }));
    simulation = costing(100);
    looks = 0;
    const write = async (account: Keypair) => {
      draft = build([call(VAULT, "run")], 30, "10000", account);
      return { raw: { build: () => draft } };
    };
    const simulateTransaction = async () => {
      looks += 1;
      return simulation;
    };
    newVault.mockReset().mockImplementation((_, __, ___, account) => write(account));
    network = {
      server: { sendTransaction: send, getTransaction: get, simulateTransaction },
      vault: (_: string, account: Keypair) => ({
        open: () => write(account),
        run: () => write(account),
      }),
      newVault,
    };
    sender = startSender(network);
  });

  it("waits until the transaction is final", async () => {
    get.mockResolvedValueOnce({ status: "NOT_FOUND", latestLedgerCloseTime: "0" });
    expect(await sender.run(VAULT, 1)).toEqual(sent());
    expect(get).toHaveBeenCalledTimes(2);
    // It is looked up by the one inside, which is ours as well.
    expect(get).toHaveBeenLastCalledWith(hashOf(lastSent().innerTransaction));
    expectSigned(lastSent());
    expectSigned(lastSent().innerTransaction);
  });

  it("sends nothing the vault would refuse, and passes on the reason", async () => {
    simulation = refused("HostError: Error(Contract, #61)\n\nEvent log");
    await expect(sender.run(VAULT, 1)).rejects.toMatchObject({
      code: "StillWaiting",
      reason: null,
    });
    simulation = refused(
      "HostError: Error(Contract, #54)\n\nEvent log (newest first):\n" +
        "   0: [Diagnostic Event] topics:[error, Error(Contract, #54)], data:...\n" +
        "   1: [Diagnostic Event] topics:[error, Error(Contract, #3)], data:...",
    );
    await expect(sender.run(VAULT, 1)).rejects.toMatchObject({
      code: "CallFailed",
      reason: "Contract, #3",
    });
    const last = told(xdr.ScError.sceContract(54));
    for (const [first, reason] of [
      [xdr.ScError.sceContract(3), "Contract, #3"],
      [xdr.ScError.sceAuth(xdr.ScErrorCode.scecInvalidAction), "Auth, InvalidAction"],
    ] as const) {
      simulation = refused("HostError: Error(Contract, #54)", told(first), last);
      await expect(sender.run(VAULT, 1)).rejects.toMatchObject({ code: "CallFailed", reason });
    }
    simulation = refused("HostError: Error(Contract, #54)", last);
    await expect(sender.run(VAULT, 1)).rejects.toMatchObject({ reason: null });
    simulation = refused("HostError: Error(Crypto, InvalidInput)");
    await expect(sender.run(VAULT, 1)).rejects.toMatchObject({ code: "WrongSignature" });
    simulation = refused("HostError: Error(Budget, ExceededLimit) secret detail");
    await expect(sender.run(VAULT, 1)).rejects.toMatchObject({
      code: "Failed",
      message: "Stellar refused this call in a test run.",
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("opens a question like any other call", async () => {
    expect(await sender.open(VAULT, 1, [])).toEqual(sent());
    simulation = refused("HostError: Error(Contract, #61)");
    await expect(sender.open(VAULT, 1, [])).rejects.toMatchObject({ code: "StillWaiting" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("gives a new vault's address before anything is sent", async () => {
    const heard = vi.fn(() => expect(send).not.toHaveBeenCalled());
    const created = await sender.create(NEW_VAULT, heard);
    expect(created).toEqual({ vault: OTHER, transaction: hashOf(lastSent()) });
    expect(heard).toHaveBeenCalledExactlyOnceWith(OTHER, Number(draft.timeBounds!.maxTime));
    expect(newVault.mock.calls[0]!.slice(0, 2)).toEqual([NEW_VAULT, CODE]);
  });

  it("looks for a new vault at the same address after being overtaken", async () => {
    get.mockResolvedValueOnce({ status: "FAILED" });
    await sender.create(NEW_VAULT, () => {});
    const [first, second] = newVault.mock.calls.map(([, , salt]) => salt);
    expect(first).toHaveLength(32);
    expect(second).toEqual(first);
    await sender.create(NEW_VAULT, () => {});
    expect(newVault.mock.calls[2]![2]).not.toEqual(first);
  });

  it("sends nothing if a new vault would be refused, or its code isn't there", async () => {
    const heard = vi.fn();
    simulation = refused("HostError: Error(Contract, #4)");
    await expect(sender.create(NEW_VAULT, heard)).rejects.toMatchObject({ code: "TextNotAllowed" });
    newVault.mockRejectedValueOnce({ code: 404, message: "Could not obtain contract wasm" });
    await expect(sender.create(NEW_VAULT, heard)).rejects.toThrow("isn't on this network yet");
    expect(heard).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps trying while Stellar is busy", async () => {
    send.mockResolvedValueOnce({ status: "TRY_AGAIN_LATER" });
    await sender.run(VAULT, 1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(looks).toBe(1);
  });

  it("finds out what happened when the reply to sending is lost", async () => {
    send.mockRejectedValueOnce(new Error("socket closed"));
    get.mockRejectedValueOnce(new Error("socket closed"));
    expect(await sender.run(VAULT, 1)).toEqual(sent());
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("looks again after being overtaken, but not forever", async () => {
    get.mockResolvedValueOnce({ status: "FAILED" });
    await sender.run(VAULT, 1);
    expect(looks).toBe(2);
    get.mockResolvedValue({ status: "FAILED" });
    await expect(sender.run(VAULT, 1)).rejects.toThrow("overtaken");
    expect(looks).toBe(4);
  });

  it("gives up only once the transaction can never be included", async () => {
    get.mockResolvedValueOnce({ status: "NOT_FOUND", latestLedgerCloseTime: String(nowish()) });
    get.mockResolvedValue({ status: "NOT_FOUND", latestLedgerCloseTime: String(nowish() + 31) });
    await expect(sender.run(VAULT, 1)).rejects.toThrow("never will");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("pays for a new vault up to the limit, and half of that for any other call", async () => {
    simulation = costing(10_000_001 - INCLUDED);
    const tooMuch = "Stellar asks 1.0000001 XLM for this, more than we pay at once.";
    await expect(sender.run(VAULT, 1)).rejects.toMatchObject({
      code: "TooExpensive",
      message: tooMuch,
    });
    expect(send).not.toHaveBeenCalled();
    await sender.create(NEW_VAULT, () => {});
    simulation = costing(10_000_000 - INCLUDED);
    expect(await sender.run(VAULT, 1)).toEqual(sent());

    send.mockClear();
    const heard = vi.fn();
    simulation = costing(20_000_001 - INCLUDED);
    await expect(sender.create(NEW_VAULT, heard)).rejects.toMatchObject({ code: "TooExpensive" });
    expect(heard).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    simulation = costing(20_000_000 - INCLUDED);
    await sender.create(NEW_VAULT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("can pay more than one transaction can offer by itself", async () => {
    const fee = 5_000_000_000;
    simulation = costing(fee);
    sender = startSender(network, 100_000_000_000n);
    await sender.run(VAULT, 1);
    expect(lastSent().fee).toBe(String(fee + INCLUDED));
    expect(Number(lastSent().innerTransaction.fee)).toBeLessThan(fee);
  });
});

describe("sending what a signer signed", () => {
  /** What Stellar took, by the hash of what the signer signed. It takes each only once. */
  const taken = new Map<string, FeeBumpTransaction>();
  const send = vi.fn(async (transaction: FeeBumpTransaction) => {
    const hash = hashOf(transaction.innerTransaction);
    if (taken.has(hash)) return { status: "ERROR" };
    taken.set(hash, transaction);
    return { status: "PENDING" };
  });
  const get = vi.fn(async (hash: string): Promise<object> => {
    const transaction = taken.get(hash);
    if (!transaction) return { status: "NOT_FOUND", latestLedgerCloseTime: "0" };
    return { status: "SUCCESS", ledger: 77, envelopeXdr: transaction.toEnvelope() };
  });
  const simulate = vi.fn();
  const signed = build([call(VAULT, "seal")]);
  let sender: StellarSender;

  beforeEach(() => {
    taken.clear();
    send.mockClear();
    get.mockClear();
    simulate.mockReset().mockResolvedValue({ transactionData: {}, result: {} });
    sender = startSender({
      server: { sendTransaction: send, getTransaction: get, simulateTransaction: simulate },
    });
  });
  afterEach(() => vi.useRealTimers());

  const forward = (transaction = signed) => sender.forward(VAULT, [TOKEN], transaction.toXdr());

  it("pays the fee, and leaves what was signed as it is", async () => {
    const reply = await forward();
    const [[sent]] = send.mock.calls as [[FeeBumpTransaction]];
    expect(sent.feeSource).not.toBe(ama.publicKey());
    expectSigned(sent);
    expect(sent.innerTransaction.toXdr()).toBe(signed.toXdr());
    // The outer transaction's hash, because that is the one in the vault's history.
    expect(reply).toEqual({ transaction: hashOf(sent), ledger: 77, question: 1 });
  });

  it("counts the same transaction again as a success, and pays only once", async () => {
    const first = await forward();
    expect(await forward()).toEqual(first);
    simulate.mockResolvedValue(rejected("HostError: Error(Contract, #24)"));
    expect(await forward()).toEqual(first);
    vi.useFakeTimers({ now: Date.now() + 3_600_000, toFake: ["Date"] });
    expect(await forward()).toEqual(first);
    expect(taken.size).toBe(1);
  });

  it("sends it once if it comes twice at the same time", async () => {
    const [first, second] = await Promise.all([forward(), forward()]);
    expect(second).toEqual(first);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends one thing at a time for each wallet, and keeps nobody else waiting", async () => {
    let arrive = () => {};
    get.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (arrive = resolve));
      return { status: "NOT_FOUND", latestLedgerCloseTime: "0" };
    });
    const slow = forward();
    await vi.waitFor(() => expect(get).toHaveBeenCalled());
    await expect(forward(build([call(VAULT, "stop")]))).rejects.toMatchObject({
      code: "OneAtATime",
    });
    const others = Array.from({ length: 10 }, () =>
      forward(build([call(VAULT, "seal")], 60, "100", Keypair.random())),
    );
    await Promise.all(others);
    arrive();
    await slow;
    await forward(build([call(VAULT, "stop")]));
    expect(taken.size).toBe(12);
  });

  it("asks to sign again if something else took its place", async () => {
    send.mockResolvedValueOnce({ status: "ERROR" });
    await expect(forward()).rejects.toMatchObject({
      code: "SignAgain",
    });
    // That one is over and done with, so the same transaction gets a new chance.
    await forward();
    expect(taken.size).toBe(1);
  });

  it("refuses an answer in someone else's name before paying anything", async () => {
    // Any other kind of test run only writes down whose approval would be needed.
    simulate.mockImplementation(async (_, __, mode) =>
      mode === "enforce"
        ? rejected("HostError: Error(Auth, InvalidAction)")
        : { transactionData: {}, result: {} },
    );
    await expect(forward()).rejects.toMatchObject({
      code: "NotAuthorised",
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses another vault, extra operations and a late transaction before paying", async () => {
    const refusal = (transaction: Transaction) =>
      forward(transaction).catch((error: { code: string }) => error.code);
    expect(await refusal(build([call(OTHER, "seal")]))).toBe("NotAllowed");
    expect(await refusal(build([call(VAULT, "seal"), pay]))).toBe("NotAllowed");
    const late = build([call(VAULT, "seal")]);
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    expect(await refusal(late)).toBe("SignedTooLate");
    expect(simulate).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("pays at most half as much as for a new vault", async () => {
    const costly = (fee: number) => {
      const resources = new SorobanDataBuilder().setResourceFee(fee).build();
      const builder = new TransactionBuilder(new Account(ama.publicKey(), "1"), {
        fee: "100",
        networkPassphrase: PASSPHRASE,
      });
      const transaction = builder
        .addOperation(call(VAULT, "seal"))
        .setSorobanData(resources)
        .setTimeout(60)
        .build();
      transaction.sign(ama);
      return transaction;
    };
    await expect(forward(costly(10_000_000))).rejects.toMatchObject({
      code: "TooExpensive",
    });
    expect(send).not.toHaveBeenCalled();
    await forward(costly(9_900_000));
    expect(send).toHaveBeenCalledTimes(1);
  });
});
