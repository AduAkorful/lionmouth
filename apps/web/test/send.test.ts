import {
  Account,
  Keypair,
  Networks,
  Operation,
  rpc,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { send } from "../src/data/calls.ts";

const key = Keypair.random();
const transaction = new TransactionBuilder(new Account(key.publicKey(), "1"), {
  fee: "100",
  networkPassphrase: Networks.TESTNET,
})
  .addOperation(Operation.bumpSequence({ bumpTo: "2" }))
  .setTimeout(60)
  .build();
transaction.sign(key);
const signed = transaction.toXdr();

const sending = (status: string) =>
  vi
    .spyOn(rpc.Server.prototype, "sendTransaction")
    .mockResolvedValue({ status, hash: "ab" } as never);
const polling = (status: string) =>
  vi.spyOn(rpc.Server.prototype, "pollTransaction").mockResolvedValue({ status } as never);

afterEach(() => vi.restoreAllMocks());

describe("sending money", () => {
  it("returns the hash once the transaction is final", async () => {
    sending("PENDING");
    polling("SUCCESS");
    await expect(send(signed)).resolves.toBe("ab");
  });

  it("says nothing was sent only when that is certain", async () => {
    sending("ERROR");
    await expect(send(signed)).rejects.toThrow(/Nothing was sent/);
    sending("TRY_AGAIN_LATER");
    await expect(send(signed)).rejects.toThrow(/Nothing was sent/);
    sending("PENDING");
    polling("FAILED");
    await expect(send(signed)).rejects.toThrow(/Nothing was sent/);
  });

  it("warns that it may still arrive when nobody knows", async () => {
    sending("PENDING");
    polling("NOT_FOUND");
    await expect(send(signed)).rejects.toThrow(/may still go through/);
    vi.spyOn(rpc.Server.prototype, "pollTransaction").mockRejectedValue(new TypeError("offline"));
    await expect(send(signed)).rejects.toThrow(/may still go through/);
    vi.spyOn(rpc.Server.prototype, "sendTransaction").mockRejectedValue(new TypeError("offline"));
    await expect(send(signed)).rejects.toThrow(/may still go through/);
  });
});
