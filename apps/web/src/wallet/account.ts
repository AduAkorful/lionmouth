/** What an account holds, read straight from Stellar's test network. */
import { ASSETS } from "@lionmouth/shared";
import { Asset, Keypair, StrKey, xdr } from "@stellar/stellar-sdk";

import { server } from "../data/network.ts";
import { NO_NETWORK } from "../data/words.ts";
import { WalletError } from "./error.ts";

const FRIENDBOT_URL = "https://friendbot.stellar.org";
/** An issuer can stop a wallet from using its asset. This flag says that it hasn't. */
const AUTHORIZED = 1;
/** What an account has to keep for each thing Stellar stores about it, in stroops. */
const RESERVE = 5_000_000n;
/** Friendbot can answer a few seconds before Stellar's other servers have heard the news. */
const NEWS_TAKES = { tries: 15, wait: 1_000 };

const USDC = ASSETS.find(({ code }) => code === "USDC")!;

/** Amounts are in the smallest unit. */
export interface Holdings {
  exists: boolean;
  xlm: bigint;
  /** What can be sent of it. Every account has to keep a little for itself. */
  xlmToSend: bigint;
  /** Null while the wallet doesn't accept USDC. */
  usdc: bigint | null;
}

export async function readAccount(address: string): Promise<Holdings> {
  const { account, holding } = await look(address, USDC.code, USDC.issuer!);
  return {
    exists: account !== null,
    xlm: account?.balance ?? 0n,
    xlmToSend: account ? toSend(account) : 0n,
    usdc: holding?.balance ?? null,
  };
}

/** Stellar's own rule: two reserves, one more for each entry, and nothing that is on offer. */
function toSend({ balance, numSubEntries, ext }: xdr.AccountEntry): bigint {
  const more = ext.type === "v1" ? ext.v1 : null;
  const others = more?.ext.type === "v2" ? more.ext.v2 : null;
  const entries = 2 + numSubEntries + (others?.numSponsoring ?? 0) - (others?.numSponsored ?? 0);
  const left = balance - RESERVE * BigInt(entries) - (more?.liabilities.selling ?? 0n);
  return left > 0n ? left : 0n;
}

/**
 * Whether a payment of this asset to this address could arrive. "unused" is an address nobody has
 * used yet. XLM can still go there, and it may well be a typing mistake.
 */
export async function canReceive(address: string, code: string): Promise<"yes" | "no" | "unused"> {
  const asset = ASSETS.find((asset) => asset.code === code);
  if (!asset) throw new RangeError("Lionmouth doesn't know this asset.");
  if (StrKey.isValidContract(address)) return "yes";
  if (!StrKey.isValidEd25519PublicKey(address)) return "no";
  if (asset.issuer === null) return (await readAccount(address)).exists ? "yes" : "unused";
  const { holding } = await look(address, code, asset.issuer);
  return holding !== null && (holding.flags & AUTHORIZED) !== 0 ? "yes" : "no";
}

/** Fills an account with test XLM, and waits until it can be used. */
export async function fund(address: string): Promise<void> {
  const reply = await fetch(`${FRIENDBOT_URL}/?addr=${address}`).catch((cause: unknown) => {
    throw new WalletError("failed", NO_NETWORK, { cause });
  });
  if (reply.ok) {
    for (let i = 0; i < NEWS_TAKES.tries; i++) {
      if ((await readAccount(address)).exists) return;
      await new Promise((resolve) => setTimeout(resolve, NEWS_TAKES.wait));
    }
  }
  // Friendbot answers 400 to an account that already has its test XLM, and to any other mistake.
  if (reply.status === 400 && (await readAccount(address)).exists) return;
  throw new WalletError(
    "failed",
    "Stellar's test network didn't hand out any test XLM. Wait a minute, then try again.",
  );
}

async function look(address: string, code: string, issuer: string) {
  const accountId = Keypair.fromPublicKey(address).xdrAccountId();
  const asset = new Asset(code, issuer).toTrustLineXdrObject();
  const { entries } = await server
    .getLedgerEntries(
      xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId })),
      xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId, asset })),
    )
    .catch((cause: unknown) => {
      throw new WalletError(
        "failed",
        "Stellar can't be reached. Check your connection, then try again.",
        { cause },
      );
    });
  let account: xdr.AccountEntry | null = null;
  let holding: xdr.TrustLineEntry | null = null;
  for (const { val } of entries) {
    if (val.type === "account") account = val.value;
    if (val.type === "trustline") holding = val.value;
  }
  return { account, holding };
}
