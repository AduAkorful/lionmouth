import {
  Account,
  Address,
  Keypair,
  nativeToScVal,
  Networks,
  Operation,
  rpc,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { completeCall, firstError, PatientServer } from "../src/stellar.js";

const contract = StrKey.encodeContract(new Uint8Array(32).fill(7));
const draft = new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"), {
  fee: "100",
  networkPassphrase: Networks.TESTNET,
})
  .addOperation(
    Operation.invokeContractFunction({ contract, function: "ask", args: [nativeToScVal(1)] }),
  )
  .setTimeout(30)
  .build();
const approval = new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(contract).toScAddress(),
        functionName: "ask",
        args: [],
      }),
    ),
    subInvocations: [],
  }),
});
const trial = (fee: number) =>
  ({
    _parsed: true,
    transactionData: new SorobanDataBuilder().setResourceFee(fee).setResources(1, 2, 3),
    result: { auth: [approval], retval: nativeToScVal(1) },
  }) as unknown as rpc.Api.SimulateTransactionSuccessResponse;

describe("completeCall", () => {
  // Stellar writes a transaction's own fee in 32 bits, which ends at 429 XLM.
  it.each([1_000, 2 ** 32, 90_000_000_000])("keeps a cost of %i stroops out of the fee", (cost) => {
    const call = completeCall(draft, trial(cost));
    expect(call.fee).toBe("100");
    const { ext } = (call.toEnvelope().value as xdr.TransactionV1Envelope).tx;
    expect(ext.type === "sorobanData" && ext.value.toXdr("base64")).toBe(
      trial(cost).transactionData.build().toXdr("base64"),
    );
    const paid = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.random(),
      "100",
      call,
      Networks.TESTNET,
    );
    expect(paid.fee).toBe(String(cost + 200));
  });

  it("changes nothing else, and adds what has to be approved", () => {
    const call = completeCall(draft, trial(1_000));
    const [before, after] = [draft.operations[0]!, call.operations[0]!];
    if (before.type !== "invokeHostFunction" || after.type !== "invokeHostFunction") {
      throw new Error("Both should call a contract.");
    }
    expect(after.func.toXdr("base64")).toBe(before.func.toXdr("base64"));
    expect(after.auth?.map((entry) => entry.toXdr("base64"))).toEqual([approval.toXdr("base64")]);
    expect(call.source).toBe(draft.source);
    expect(call.sequence).toBe(draft.sequence);
    expect(call.timeBounds).toEqual(draft.timeBounds);
    expect(call.signatures).toEqual([]);
  });
});

describe("PatientServer", () => {
  const once = vi.spyOn(rpc.Server.prototype, "simulateTransaction");
  const busy = { code: -32_004, message: "preflight queue full; retry later" };
  const server = new PatientServer("https://unused.invalid", {}, 0);
  afterEach(() => void once.mockReset());

  it("asks again while the server is busy", async () => {
    const answer = trial(1);
    once.mockRejectedValueOnce(busy).mockRejectedValueOnce(busy).mockResolvedValueOnce(answer);
    expect(await server.simulateTransaction(draft, undefined, "enforce")).toBe(answer);
    expect(once).toHaveBeenCalledTimes(3);
    expect(once).toHaveBeenLastCalledWith(draft, undefined, "enforce");
  });

  it("gives up in the end, and at once if something else is wrong", async () => {
    once.mockRejectedValue(busy);
    await expect(server.simulateTransaction(draft)).rejects.toBe(busy);
    expect(once).toHaveBeenCalledTimes(5);
    once.mockReset().mockRejectedValue({ code: -32_602, message: "invalid parameters" });
    await expect(server.simulateTransaction(draft)).rejects.toMatchObject({ code: -32_602 });
    expect(once).toHaveBeenCalledTimes(1);
  });
});

describe("finding out why a test run was refused", () => {
  const event = (topics: xdr.ScVal[], at: string | null = contract) =>
    new xdr.DiagnosticEvent({
      inSuccessfulContractCall: false,
      event: new xdr.ContractEvent({
        ext: { type: "v0" } as never,
        contractId: (at && new xdr.ContractId(StrKey.decodeContract(at))) as never,
        type: "diagnostic" as never,
        body: {
          type: "v0",
          value: new xdr.ContractEventV0({ topics, data: xdr.ScVal.scvVoid() }),
        } as never,
      }),
    });
  const symbol = xdr.ScVal.scvSymbol;
  const failed = (error: xdr.ScError, at?: string | null) =>
    event([symbol("error"), xdr.ScVal.scvError(error)], at);
  const auth = xdr.ScError.sceAuth(xdr.ScErrorCode.scecInvalidAction);
  const own = xdr.ScError.sceContract(54);

  it("takes the first error, and says where it happened", () => {
    const called = event([symbol("fn_call"), xdr.ScVal.scvError(own)]);
    const odd = event([symbol("error"), symbol("nothing")]);
    expect(firstError([called, odd, failed(auth), failed(own)])).toEqual({
      error: auth,
      at: contract,
    });
    expect(firstError([failed(own, null), failed(auth)])).toEqual({ error: own, at: null });
  });

  it("finds nothing where nothing is told", () => {
    expect(firstError([])).toBeNull();
    expect(firstError([event([])])).toBeNull();
  });
});
