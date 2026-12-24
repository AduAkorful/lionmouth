/**
 * Runs a signer's own call on Stellar without making it, so they find out now what would go wrong
 * once the answers open.
 *
 * Only Stellar's public server sees the call. Neither the other signers nor Lionmouth's server do.
 */
import { type Contract, firstError, formatAmount, type Settings } from "@lionmouth/shared";
import {
  Account,
  Address,
  BASE_FEE,
  Keypair,
  Operation,
  rpc,
  scValToBigInt,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

import { PASSPHRASE, server } from "../data/network.ts";
import { short } from "../data/words.ts";
import type { Interface } from "./interface.ts";

/** Money that a call takes from the vault. */
export interface Taken {
  /** The asset's code. */
  asset: string;
  amount: bigint;
  /** An address. */
  to: string;
}

export type Trial = { works: true; takes: Taken[] } | { works: false; why: string };

export async function tryOut(
  vault: string,
  settings: Pick<Settings, "assets">,
  contract: Contract,
  name: string,
  args: Uint8Array,
  errors: Interface["errors"],
): Promise<Trial> {
  const list = xdr.ScVal.fromXDR(args);
  if (list.type !== "scvVec") throw new TypeError("These aren't a call's arguments.");
  const call = Operation.invokeContractFunction({
    contract: contract.address,
    function: name,
    args: [...(list.vec ?? [])],
  });
  // Nobody signs or sends this, so it can come from an account that doesn't exist.
  const nobody = new Account(Keypair.random().publicKey(), "0");
  const draft = new TransactionBuilder(nobody, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(call)
    .setTimeout(60)
    .build();
  const tried = await server.simulateTransaction(draft, undefined, "record_allow_nonroot");
  if (rpc.Api.isSimulationError(tried)) {
    return { works: false, why: refusal(tried.events, settings, contract, errors) };
  }
  return readApprovals(tried.result?.auth ?? [], vault, settings, contract);
}

/** What the vault, and anyone else, would have to approve for the call to go through. */
export function readApprovals(
  approvals: readonly xdr.SorobanAuthorizationEntry[],
  vault: string,
  { assets }: Pick<Settings, "assets">,
  contract: Contract,
): Trial {
  const takes: Taken[] = [];
  for (const { credentials, rootInvocation } of approvals) {
    const who = approver(credentials);
    if (who !== vault) {
      const whose = who === null ? "someone else" : short(who);
      return {
        works: false,
        why: `This also needs the approval of ${whose}, which the multisig can't give.`,
      };
    }
    // The vault makes the call itself, so only what happens further inside needs its approval.
    const isCall = targetOf(rootInvocation) === contract.address;
    for (const inner of isCall ? rootInvocation.subInvocations : [rootInvocation]) {
      const taken = readTransfer(inner, vault, assets);
      if (!taken) {
        return {
          works: false,
          why: `${contract.name} asks for an approval that the multisig can't give. It can only let a contract take an exact amount of its assets.`,
        };
      }
      takes.push(taken);
    }
  }
  return { works: true, takes };
}

/** Null for whoever pays for the transaction, which is never the vault. */
function approver(credentials: xdr.SorobanCredentials): string | null {
  switch (credentials.type) {
    case "sorobanCredentialsAddress":
    case "sorobanCredentialsAddressV2":
      return Address.fromScAddress(credentials.value.address).toString();
    case "sorobanCredentialsAddressWithDelegates":
      return Address.fromScAddress(credentials.value.addressCredentials.address).toString();
    default:
      return null;
  }
}

function targetOf({ function: approved }: xdr.SorobanAuthorizedInvocation): string | null {
  return approved.type === "sorobanAuthorizedFunctionTypeContractFn"
    ? Address.fromScAddress(approved.contractFn.contractAddress).toString()
    : null;
}

/** A plain transfer out of the vault of something it holds, or null for anything else. */
function readTransfer(
  invocation: xdr.SorobanAuthorizedInvocation,
  vault: string,
  assets: Settings["assets"],
): Taken | null {
  const { function: approved, subInvocations } = invocation;
  const asset = assets.find(({ token }) => token === targetOf(invocation));
  if (
    !asset ||
    subInvocations.length > 0 ||
    approved.type !== "sorobanAuthorizedFunctionTypeContractFn" ||
    approved.contractFn.functionName.toString() !== "transfer"
  ) {
    return null;
  }
  const [from, to, amount, ...rest] = approved.contractFn.args;
  if (from?.type !== "scvAddress" || to?.type !== "scvAddress" || amount?.type !== "scvI128") {
    return null;
  }
  return rest.length === 0 && Address.fromScVal(from).toString() === vault
    ? { asset: asset.code, amount: scValToBigInt(amount), to: Address.fromScVal(to).toString() }
    : null;
}

/** The errors of an asset's own contract, which is built into Stellar. */
const NOT_ENOUGH = 10;
const CANT_HOLD = 13;

/** Why it would fail, from the first thing that went wrong. */
function refusal(
  events: readonly xdr.DiagnosticEvent[],
  { assets }: Pick<Settings, "assets">,
  { name, address }: Contract,
  errors: Interface["errors"],
): string {
  const first = firstError(events);
  if (!first) return `${name} would refuse this.`;
  const { error, at } = first;
  if (error.type !== "sceContract") {
    return `${name} would fail on this. Check each value against what it expects.`;
  }
  const asset = assets.find(({ token }) => token === at);
  if (asset && error.value === NOT_ENOUGH) {
    return `The multisig doesn't hold enough ${asset.code} for this right now.`;
  }
  if (asset && error.value === CANT_HOLD)
    return `Whoever gets the ${asset.code} can't hold it yet.`;
  const own = at === address ? errors.get(error.value) : undefined;
  if (!own) return `${name} would refuse this, with error ${error.value}.`;
  return `${name} would refuse this: ${own.about || own.name}`.replace(/\.?$/, ".");
}

/** "400 XLM". */
export const sayTaken = ({ asset, amount }: Taken, assets: Settings["assets"]): string => {
  const decimals = assets.find(({ code }) => code === asset)?.decimals ?? 0;
  return `${formatAmount(amount, decimals)} ${asset}`;
};
