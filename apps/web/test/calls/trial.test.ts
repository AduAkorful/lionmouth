import { Address, Keypair, nativeToScVal, rpc, StrKey, xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { tryOut } from "../../src/calls/trial.ts";
import { contract, invocation, pool, usdc } from "../stellar.ts";

const VAULT = contract(1);
const POOL = { name: "Pool", address: pool };
const ASSETS = { assets: [{ code: "USDC", token: usdc.token, decimals: 7 }] };
const ERRORS = new Map([
  [7, { name: "FeeTooHigh", about: "The fee is more than ten percent" }],
  [8, { name: "Paused", about: "" }],
]);
const NO_ARGS = xdr.ScVal.scvVec([]).toXDR();

const callTo = (at: string, name: string, args: xdr.ScVal[] = []) =>
  new xdr.InvokeContractArgs({
    contractAddress: new Address(at).toScAddress(),
    functionName: name as never,
    args,
  });
const transfer = (
  from: string,
  to: string,
  amount: bigint,
  token = usdc.token,
  name = "transfer",
) =>
  callTo(token, name, [
    new Address(from).toScVal(),
    new Address(to).toScVal(),
    nativeToScVal(amount, { type: "i128" }),
  ]);
const approval = (who: string, root: xdr.SorobanAuthorizedInvocation) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(who).toScAddress(),
        nonce: 0n,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: root,
  });

function failedAt(at: string, error: xdr.ScError) {
  const says = [xdr.ScVal.scvSymbol("error"), xdr.ScVal.scvError(error)];
  return new xdr.DiagnosticEvent({
    inSuccessfulContractCall: false,
    event: new xdr.ContractEvent({
      ext: { type: "v0" } as never,
      contractId: new xdr.ContractId(StrKey.decodeContract(at)) as never,
      type: "diagnostic" as never,
      body: {
        type: "v0",
        value: new xdr.ContractEventV0({ topics: says, data: xdr.ScVal.scvVoid() }),
      } as never,
    }),
  });
}

/** Stellar answers the next call with this. */
function stellarSays(reply: object) {
  return vi
    .spyOn(rpc.Server.prototype, "simulateTransaction")
    .mockResolvedValue({ _parsed: true, id: "1", latestLedger: 1, events: [], ...reply } as never);
}
const approvals = (...auth: xdr.SorobanAuthorizationEntry[]) =>
  stellarSays({
    transactionData: {},
    minResourceFee: "1",
    result: { auth, retval: xdr.ScVal.scvVoid() },
  });
const fails = (...events: xdr.DiagnosticEvent[]) => stellarSays({ error: "HostError", events });
const tried = () => tryOut(VAULT, ASSETS, POOL, "f", NO_ARGS, ERRORS);

afterEach(() => vi.restoreAllMocks());

describe("trying out a call that works", () => {
  it("takes nothing when it needs no approval, or only that of the call itself", async () => {
    approvals();
    await expect(tried()).resolves.toEqual({ works: true, takes: [] });
    approvals(approval(VAULT, invocation(callTo(pool, "f"))));
    await expect(tried()).resolves.toEqual({ works: true, takes: [] });
  });

  it("tells what it would take from the vault, wherever in the call that happens", async () => {
    const takes = invocation(transfer(VAULT, pool, 50n));
    approvals(approval(VAULT, invocation(callTo(pool, "f"), [takes])));
    const taken = { works: true, takes: [{ asset: "USDC", amount: 50n, to: pool }] };
    await expect(tried()).resolves.toEqual(taken);
    approvals(approval(VAULT, takes));
    await expect(tried()).resolves.toEqual(taken);
  });

  it("asks Stellar the way the vault would, with a call that isn't the first", async () => {
    const asked = approvals();
    await tried();
    expect(asked).toHaveBeenCalledWith(expect.anything(), undefined, "record_allow_nonroot");
  });
});

describe("trying out a call that the vault couldn't make", () => {
  it("tells that someone else would have to approve it", async () => {
    const someone = Keypair.random().publicKey();
    approvals(approval(someone, invocation(callTo(pool, "f"))));
    await expect(tried()).resolves.toMatchObject({
      works: false,
      why: expect.stringContaining(someone.slice(-4)),
    });
  });

  it.each([
    ["an allowance", invocation(transfer(VAULT, pool, 5n, usdc.token, "approve"))],
    ["a token that isn't the vault's", invocation(transfer(VAULT, pool, 5n, contract(9)))],
    ["someone else's money", invocation(transfer(pool, VAULT, 5n))],
    [
      "a transfer that starts something else",
      invocation(transfer(VAULT, pool, 5n), [invocation(callTo(pool, "g"))]),
    ],
    ["another call", invocation(callTo(contract(9), "g"))],
  ])("tells that it needs %s", async (_, inner) => {
    approvals(approval(VAULT, invocation(callTo(pool, "f"), [inner])));
    await expect(tried()).resolves.toMatchObject({
      works: false,
      why: expect.stringMatching(/an approval that the multisig can't give/),
    });
  });
});

describe("trying out a call that fails", () => {
  const own = (number: number) => xdr.ScError.sceContract(number);

  it.each<[string, xdr.DiagnosticEvent[], RegExp]>([
    ["in the contract's own words", [failedAt(pool, own(7))], /refuse this: The fee is more than/],
    ["by the name of an error without words", [failedAt(pool, own(8))], /refuse this: Paused\.$/],
    ["by a number it has no name for", [failedAt(pool, own(9))], /with error 9/],
    ["by the first of several", [failedAt(pool, own(8)), failedAt(pool, own(7))], /Paused/],
    ["when the vault has too little", [failedAt(usdc.token, own(10))], /doesn't hold enough USDC/],
    ["when nobody could receive it", [failedAt(usdc.token, own(13))], /can't hold it yet/],
    // The number means something else in a contract that isn't the asset's own.
    ["without mistaking whose error it is", [failedAt(contract(9), own(7))], /with error 7/],
    [
      "when a value is of the wrong kind",
      [failedAt(pool, xdr.ScError.sceValue(2 as never))],
      /each value/,
    ],
    ["when nothing says why", [], /Pool would refuse this\.$/],
  ])("tells why %s", async (_, events, words) => {
    fails(...events);
    await expect(tried()).resolves.toMatchObject({
      works: false,
      why: expect.stringMatching(words),
    });
  });
});
