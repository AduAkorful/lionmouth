/** The few testnet calls the shared library doesn't cover: funding, uploading and sending. */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import { accountKey, completeCall, type Key, PatientServer, VaultClient } from "@lionmouth/shared";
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
  type FeeBumpTransaction,
  type Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

export const NETWORK = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: Networks.TESTNET,
};
/** XLM's own contract. Its address follows from the network, so it is worked out, never typed in. */
export const XLM = Asset.native().contractId(NETWORK.networkPassphrase);

const EXPLORER = "https://stellar.expert/explorer/testnet";
const BUILT = new URL("../target/wasm32v1-none/release/", import.meta.url);
const CODE = { vault: "lionmouth_vault.wasm", "example pool": "lionmouth_example_pool.wasm" };

export const server = new PatientServer(NETWORK.rpcUrl);
export const txLink = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const contractLink = (id: string) => `${EXPLORER}/contract/${id}`;

/** A new account with free test money. Its key lives only as long as this program. */
export async function newAccount(): Promise<Keypair> {
  const key = Keypair.random();
  await server.fundAddress(key.publicKey());
  // The server that answers next can be a little behind the one that did this.
  for (let look = 1; ; look += 1) {
    try {
      await server.getAccount(key.publicKey());
      return key;
    } catch (error) {
      if (look === 30) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
}

async function write(from: Keypair, operation: xdr.Operation): Promise<Transaction> {
  return new TransactionBuilder(await server.getAccount(from.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();
}

async function send(from: Keypair, transaction: Transaction | FeeBumpTransaction) {
  transaction.sign(from);
  const { hash, status } = await server.sendTransaction(transaction);
  if (status !== "PENDING") throw new Error(`The network didn't take ${txLink(hash)}: ${status}`);
  const done = await server.pollTransaction(hash, { attempts: 60 });
  if (done.status !== "SUCCESS") throw new Error(`Failed: ${txLink(hash)}`);
  return { ...done, hash };
}

/** Whether the network has this code. It archives code that nobody pays to keep. */
async function hasCode(wasmHash: string): Promise<boolean> {
  const hash = Buffer.from(wasmHash, "hex");
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash }));
  const { entries, latestLedger } = await server.getLedgerEntries(key);
  return entries.some(({ liveUntilLedgerSeq = 0 }) => liveUntilLedgerSeq > latestLedger);
}

/**
 * Makes sure the built code of one of our contracts is on the network. Returns the hash that identifies it, and the
 * transaction that uploaded it, or null if someone had done that before.
 */
export async function upload(
  what: keyof typeof CODE,
): Promise<{ wasmHash: string; transaction: string | null }> {
  const wasm = await readFile(new URL(CODE[what], BUILT)).catch(() => {
    throw new Error("Build the contracts first: stellar contract build --locked");
  });
  const wasmHash = createHash("sha256").update(wasm).digest("hex");
  if (await hasCode(wasmHash)) return { wasmHash, transaction: null };
  // An account of its own, because this can use up most of the free money one gets.
  const from = await newAccount();
  const draft = await write(from, Operation.uploadContractWasm({ wasm }));
  const trial = await server.simulateTransaction(draft);
  if (!rpc.Api.isSimulationSuccess(trial)) {
    throw new Error(`The network won't take the code of the ${what}.`);
  }
  const inner = completeCall(draft, trial);
  inner.sign(from);
  const sent = await send(
    from,
    TransactionBuilder.buildFeeBumpTransaction(from, BASE_FEE, inner, NETWORK.networkPassphrase),
  );
  return { wasmHash, transaction: sent.hash };
}

/** Sends XLM to a person or a vault, and pays the fee itself. */
export async function sendXlm(from: Keypair, to: string, units: bigint): Promise<string> {
  const { hash } = await send(from, await prepareXlm(from, to, units));
  return hash;
}

/** Signs a transfer of XLM without sending it. */
export async function signXlm(from: Keypair, to: string, units: bigint): Promise<string> {
  const transfer = await prepareXlm(from, to, units);
  transfer.sign(from);
  return transfer.toXdr();
}

async function prepareXlm(from: Keypair, to: string, units: bigint): Promise<Transaction> {
  const transfer = Operation.invokeContractFunction({
    contract: XLM,
    function: "transfer",
    args: [
      new Address(from.publicKey()).toScVal(),
      new Address(to).toScVal(),
      nativeToScVal(units, { type: "i128" }),
    ],
  });
  return server.prepareTransaction(await write(from, transfer));
}

/** Asks XLM's contract, which answers for people's accounts and for vaults alike. */
export async function xlmBalance(of: string): Promise<bigint> {
  return (await read(XLM, "balance", [new Address(of).toScVal()])) as bigint;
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

/** Puts a new copy of the example pool on the network. It has no owner and nothing to set up. */
export async function createPool(from: Keypair): Promise<{ pool: string; hash: string }> {
  const { wasmHash } = await upload("example pool");
  const operation = Operation.createCustomContract({
    address: new Address(from.publicKey()),
    wasmHash: Buffer.from(wasmHash, "hex"),
  });
  const sent = await send(from, await server.prepareTransaction(await write(from, operation)));
  return { pool: Address.fromScVal(sent.returnValue!).toString(), hash: sent.hash };
}

/** Test-runs a function that only reads something. */
export async function read(contract: string, name: string, args: xdr.ScVal[]): Promise<unknown> {
  const nobody = new Account(Keypair.random().publicKey(), "0");
  const question = new TransactionBuilder(nobody, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(Operation.invokeContractFunction({ contract, function: name, args }))
    .setTimeout(30)
    .build();
  const answer = await server.simulateTransaction(question);
  if (!rpc.Api.isSimulationSuccess(answer) || !answer.result) {
    throw new Error(`${name} gave no answer.`);
  }
  return scValToNative(answer.result.retval);
}

export interface NewVault {
  signers: Record<string, Keypair>;
  payees: Record<string, Keypair>;
  /** By name. */
  contracts?: Record<string, string>;
  /** The keys of signers who don't answer with that of their wallet. */
  keys?: Record<string, Key>;
  /** What it calls XLM. */
  code?: string;
  /** How long it waits, in seconds. An hour, unless this says otherwise. */
  wait?: bigint;
}

/** Creates a vault that holds XLM and needs two matching answers. */
export async function createVault(
  from: Keypair,
  wasmHash: string,
  { signers, payees, contracts = {}, keys = {}, code = "XLM", wait = 3_600n }: NewVault,
): Promise<{ vault: string; hash: string }> {
  const tx = await VaultClient.deploy(
    {
      name: "Studio money",
      signers: Object.entries(signers).map(([name, wallet]) => ({
        name,
        wallet: wallet.publicKey(),
        key: keys[name] ?? accountKey(wallet.publicKey()),
      })),
      rules: { needed: 2, wait },
      assets: [{ code, token: XLM }],
      payees: Object.entries(payees).map(([name, key]) => ({ name, wallet: key.publicKey() })),
      contracts: Object.entries(contracts).map(([name, address]) => ({ name, address })),
    },
    { ...as(from), wasmHash, format: "hex" },
  );
  const sent = await tx.signAndSend();
  return { vault: sent.result.options.contractId, hash: sent.sendTransactionResponse!.hash };
}
