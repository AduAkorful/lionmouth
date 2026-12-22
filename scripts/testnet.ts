/** The few testnet calls the shared library doesn't cover: funding, uploading and sending. */
import { readFile } from "node:fs/promises";

import { VaultClient } from "@lionmouth/shared";
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Keypair,
  nativeToScVal,
  Networks,
  Operation,
  rpc,
  scValToNative,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";

export const NETWORK = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
};
/** XLM's own contract. Its address follows from the network, so it is worked out, never typed in. */
export const XLM = Asset.native().contractId(NETWORK.networkPassphrase);

const EXPLORER = "https://stellar.expert/explorer/testnet";
const WASM = new URL("../target/wasm32v1-none/release/lionmouth_vault.wasm", import.meta.url);

export const server = new rpc.Server(NETWORK.rpcUrl);
export const txLink = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const contractLink = (id: string) => `${EXPLORER}/contract/${id}`;

/** A new account with free test money. Its key lives only as long as this program. */
export async function newAccount(): Promise<Keypair> {
  const key = Keypair.random();
  await server.fundAddress(key.publicKey());
  return key;
}

async function send(from: Keypair, operation: xdr.Operation) {
  const account = await server.getAccount(from.publicKey());
  const draft = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();
  const tx = await server.prepareTransaction(draft);
  tx.sign(from);
  const { hash, status } = await server.sendTransaction(tx);
  if (status !== "PENDING") throw new Error(`The network didn't take ${txLink(hash)}: ${status}`);
  const done = await server.pollTransaction(hash, { attempts: 60 });
  if (done.status !== "SUCCESS") throw new Error(`Failed: ${txLink(hash)}`);
  return { ...done, hash };
}

/** Uploads the built vault and returns the hash that identifies its code. */
export async function uploadVault(from: Keypair): Promise<{ wasmHash: string; hash: string }> {
  const wasm = await readFile(WASM).catch(() => {
    throw new Error("Build the contract first: stellar contract build --locked");
  });
  const { returnValue, hash } = await send(from, Operation.uploadContractWasm({ wasm }));
  if (!returnValue) throw new Error("The network didn't return a code hash.");
  return { wasmHash: Buffer.from(scValToNative(returnValue) as Uint8Array).toString("hex"), hash };
}

export async function sendXlm(from: Keypair, to: string, units: bigint): Promise<string> {
  const { hash } = await send(
    from,
    Operation.invokeContractFunction({
      contract: XLM,
      function: "transfer",
      args: [
        new Address(from.publicKey()).toScVal(),
        new Address(to).toScVal(),
        nativeToScVal(units, { type: "i128" }),
      ],
    }),
  );
  return hash;
}

/** Asks XLM's contract, which answers for people's accounts and for vaults alike. */
export async function xlmBalance(of: string): Promise<bigint> {
  const question = new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract: XLM,
        function: "balance",
        args: [new Address(of).toScVal()],
      }),
    )
    .setTimeout(30)
    .build();
  const answer = await server.simulateTransaction(question);
  if (!rpc.Api.isSimulationSuccess(answer) || !answer.result) throw new Error("No balance found.");
  return scValToNative(answer.result.retval) as bigint;
}

/** Waits until the network's own clock reaches a time, in seconds since 1970. */
export async function waitForLedger(time: number): Promise<void> {
  const left = time * 1000 - Date.now();
  if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
  for (;;) {
    const { closeTime } = await server.getLatestLedger();
    if (Number(closeTime) >= time) return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

/** Signs and pays as one account. */
export function as(key: Keypair) {
  return { ...NETWORK, publicKey: key.publicKey(), signTransaction: key };
}

/** Creates a vault that holds XLM and needs two matching answers. */
export async function createVault(
  from: Keypair,
  wasmHash: string,
  signers: Record<string, Keypair>,
  payees: Record<string, Keypair>,
): Promise<{ vault: string; hash: string }> {
  const tx = await VaultClient.deploy(
    {
      signers: Object.entries(signers).map(([name, key]) => ({
        name,
        wallet: key.publicKey(),
        key: key.rawPublicKey(),
      })),
      rules: { needed: 2, wait: 3_600n },
      assets: [{ code: "XLM", token: XLM }],
      payees: Object.entries(payees).map(([name, key]) => ({ name, wallet: key.publicKey() })),
    },
    { ...as(from), wasmHash, format: "hex" },
  );
  const sent = await tx.signAndSend();
  return { vault: sent.result.options.contractId, hash: sent.sendTransactionResponse!.hash };
}
