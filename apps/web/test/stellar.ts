/**
 * Stands in for Stellar's server, and answers for one vault. Everything above it is the real thing:
 * the vault's generated client, Stellar's own library, and this app.
 */
import {
  accountKey,
  type Action,
  ASSETS,
  type Payee,
  type Question,
  type Seal,
  type Settings,
  VAULT_CODE,
  VaultClient,
} from "@lionmouth/shared";
import {
  Account,
  Address,
  Keypair,
  Networks,
  rpc,
  SorobanDataBuilder,
  StrKey,
  type Transaction,
  xdr,
} from "@stellar/stellar-sdk";
import { vi } from "vitest";

import { fromHex } from "../src/data/hex.ts";

export const contract = (seed: number) => StrKey.encodeContract(new Uint8Array(32).fill(seed));
export const [ama, kofi, esi] = [Keypair.random(), Keypair.random(), Keypair.random()] as const;
export const acme = Keypair.random().publicKey();
/** A contract that the vault can call. */
export const pool = contract(200);
export const usdc = ASSETS.find(({ code }) => code === "USDC")!;
/** The time of the newest ledger, whatever this computer's clock says. */
export const NOW = 1_800_000_000;
export const DAY = 86_400;

export const pay = (payee: string, amount: bigint): Action => ({
  tag: "Pay",
  values: [{ payee, asset: "USDC", amount }],
});

/** A call without values, which is all that comparing needs. */
export const callPool = (name: string): Action => ({
  tag: "Call",
  values: [
    {
      contract: "Pool",
      function: name,
      names: [],
      args: xdr.ScVal.scvVec([]).toXDR(),
      money: [],
    },
  ],
});

export function asked(id: number, part: Partial<Question> = {}): Question {
  return {
    id,
    label: `Invoice ${id}`,
    asked_by: ama.publicKey(),
    opens_at: BigInt(NOW + DAY),
    status: { tag: "Asked", values: undefined as never },
    answers: [],
    ...part,
  };
}

const settings = (): Settings => ({
  name: "Studio money",
  rules: { needed: 2, wait: BigInt(DAY) },
  assets: [{ code: "USDC", token: usdc.token, decimals: 7 }],
  signers: [ama, kofi, esi].map((key, i) => ({
    name: ["Ama", "Kofi", "Esi"][i]!,
    wallet: key.publicKey(),
    key: accountKey(key.publicKey()),
  })),
  contracts: [{ name: "Pool", address: pool }],
});

type Invocation = xdr.SorobanAuthorizedInvocation;
export const invocation = (call: xdr.InvokeContractArgs, subInvocations: Invocation[] = []) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations,
  });

export class FakeStellar {
  /** The hash of the code that the vaults run. */
  code: string = VAULT_CODE;
  settings = settings();
  payees: Payee[] = [{ name: "Acme", wallet: acme }];
  questions: Question[] = [];
  /** Which address each name has stood for, by the name in small letters. */
  former = new Map<string, string>();
  /** Contracts that don't exist. */
  missing = new Set<string>();
  /** The answers handed in, by question and wallet. */
  seals = new Map<string, Seal>();
  /** The number the vault refuses the next call with. */
  refusal: number | null = null;
  /** What else the contract asks the signer to approve, besides the call itself. */
  extra: (call: xdr.InvokeContractArgs) => xdr.SorobanAuthorizationEntry[] = (call) => [
    new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation: invocation(call),
    }),
  ];
  /** The names of the calls that were tried out, oldest first. */
  readonly tried: string[] = [];

  constructor() {
    const server = rpc.Server.prototype;
    vi.spyOn(server, "getAccount").mockImplementation(async (id) => new Account(id, "5"));
    vi.spyOn(server, "getLatestLedger").mockResolvedValue({ closeTime: `${NOW}` } as never);
    vi.spyOn(server, "getContractInstance").mockImplementation(async (address) => {
      // The library throws this very object, which isn't an error.
      if (this.missing.has(address)) {
        throw { code: 404, message: "Could not obtain contract instance from server" };
      }
      return {
        executable: {
          type: "contractExecutableWasm",
          wasmHash: { value: fromHex(this.code) },
        },
      } as never;
    });
    vi.spyOn(server, "simulateTransaction").mockImplementation(async (transaction) =>
      this.#simulate(transaction as Transaction),
    );
  }

  #simulate({ operations: [operation] }: Transaction): rpc.Api.SimulateTransactionResponse {
    if (operation?.type !== "invokeHostFunction") throw new Error("Not a call.");
    if (operation.func.type !== "hostFunctionTypeInvokeContract") throw new Error("Not a call.");
    const call = operation.func.invokeContract;
    const name = new TextDecoder().decode(call.functionName.bytes);
    const reply = { _parsed: true as const, id: "1", latestLedger: 1, events: [] };
    this.tried.push(name);
    if (!Object.hasOwn(READS, name)) {
      return this.refusal === null
        ? this.#done(reply, xdr.ScVal.scvVoid(), this.extra(call))
        : { ...reply, error: `HostError: Error(Contract, #${this.refusal})\n\nEvent log` };
    }
    return this.#done(reply, READS[name as keyof typeof READS](this, call.args), []);
  }

  #done(reply: object, retval: xdr.ScVal, auth: xdr.SorobanAuthorizationEntry[]) {
    return {
      ...reply,
      minResourceFee: "100",
      transactionData: new SorobanDataBuilder(),
      result: { auth, retval },
    } as rpc.Api.SimulateTransactionSuccessResponse;
  }
}

const { spec } = new VaultClient({
  contractId: contract(1),
  rpcUrl: "https://example.org",
  networkPassphrase: Networks.TESTNET,
});
/** Writes a value the way the vault would return it. */
const returned = (name: string, value: unknown): xdr.ScVal => {
  const [type] = spec.getFunc(name).outputs;
  return spec.nativeToScVal(value, type!.type === "scSpecTypeResult" ? type!.result.okType : type!);
};

const READS = {
  settings: (vault: FakeStellar) => returned("settings", vault.settings),
  payees: (vault: FakeStellar) => returned("payees", vault.payees),
  former: (vault: FakeStellar, [name]: xdr.ScVal[]) =>
    returned("former", vault.former.get(String(name!.value).toLowerCase())),
  latest: (vault: FakeStellar) => returned("latest", vault.questions.length),
  question: (vault: FakeStellar, [id]: xdr.ScVal[]) =>
    returned("question", vault.questions[Number(id!.value) - 1]),
  sealed: (vault: FakeStellar, [id, signer]: xdr.ScVal[]) =>
    returned("sealed", vault.seals.get(`${id!.value} ${Address.fromScVal(signer!)}`)),
};
