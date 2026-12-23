/**
 * Wallets that live in the browser as extensions. Each one is reached through its own part of the
 * Stellar Wallets Kit, which is only fetched once someone needs it.
 *
 * Every answer needs a SEP-53 signature by the account's own key, and all of this runs on the test
 * network. So this list only has wallets whose own code or documentation shows that they do both.
 */
import type { ModuleInterface } from "@creit.tech/stellar-wallets-kit/types";
import { Networks, StrKey } from "@stellar/stellar-sdk";

import { short } from "../data/words.ts";
import { WalletError } from "./error.ts";
import { load } from "./load.ts";
import { checked, type Wallet } from "./wallet.ts";

export interface WalletOption {
  id: string;
  label: string;
  /** The address of a picture, or null if there is none. */
  icon: string | null;
  installed: boolean;
  installUrl: string;
}

interface Extension {
  id: string;
  label: string;
  installUrl: string;
  /** How its owner gets to the test network, in the wallet's own words, after "In Varial, ". */
  testNetwork: string;
  /** Fetches the kit's code for it. */
  open: () => Promise<ModuleInterface>;
  /** For when the kit's own answer isn't the one we need. */
  isInstalled?: () => boolean;
  /** For when the extension can tell its network but the kit doesn't ask. */
  getNetwork?: () => Promise<unknown> | undefined;
}

/** What some extensions put on the page. */
interface Page {
  xBullSDK?: unknown;
  $onekey?: { stellar?: { getNetwork?: () => Promise<unknown> } };
}
const page = () => window as unknown as Page;

const EXTENSIONS: readonly Extension[] = [
  {
    // Called Freighter until October 2026.
    id: "varial",
    label: "Varial",
    installUrl: "https://varialwallet.com",
    testNetwork: "click your account name, then the settings icon, then Network, and pick Test Net",
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/varial")).VarialModule(),
  },
  {
    id: "xbull",
    label: "xBull",
    installUrl:
      "https://chromewebstore.google.com/detail/xbull-wallet/omajpeaffjgmlpmhbfdjepdejoemifpe",
    testNetwork: "pick the test network",
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/xbull")).xBullModule(),
    // The kit always says yes, because it can open xBull's website when there is no extension.
    isInstalled: () => page().xBullSDK !== undefined,
  },
  {
    id: "onekey",
    label: "OneKey",
    installUrl: "https://onekey.so/download",
    testNetwork: "pick Stellar Testnet as the network",
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/onekey")).OneKeyModule(),
    getNetwork: () => page().$onekey?.stellar?.getNetwork?.(),
  },
  {
    id: "scopuly",
    label: "Scopuly",
    installUrl: "https://extension.scopuly.com/download",
    testNetwork: "pick Testnet as the network",
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/scopuly")).ScopulyModule(),
  },
];

const wallets = new Map<string, Wallet>();

/** Every wallet we can work with, those in this browser first. */
export async function list(): Promise<WalletOption[]> {
  const options = await Promise.all(
    EXTENSIONS.map(async (extension) => {
      const { id, label, installUrl } = extension;
      const module = await load(extension.open());
      const installed = await isInstalled(extension, module);
      return { id, label, icon: module.productIcon, installed, installUrl };
    }),
  );
  return options.sort((a, b) => Number(b.installed) - Number(a.installed));
}

/** Asks an extension to share its address. Its owner may have to allow that first. */
export async function connect(id: string): Promise<Wallet> {
  const extension = EXTENSIONS.find((extension) => extension.id === id);
  if (!extension) throw new WalletError("failed", "Lionmouth doesn't know this wallet.");
  const { address } = await ready(extension);
  if (!StrKey.isValidEd25519PublicKey(address)) {
    throw new WalletError(
      "failed",
      `This ${extension.label} account can't sign for a vault. Pick another account in it, then try again.`,
    );
  }
  return open(extension, address);
}

/** A wallet that was connected before, without asking the extension anything yet. */
export function find(id: string, address: string): Wallet | null {
  const extension = EXTENSIONS.find((extension) => extension.id === id);
  return extension ? open(extension, address) : null;
}

/** Always the same object for the same extension and address. */
function open(extension: Extension, address: string): Wallet {
  const { id: kind, label } = extension;
  const known = wallets.get(`${kind} ${address}`);
  if (known) return known;

  const sign = async <T extends { signerAddress?: string }>(
    request: (module: ModuleInterface, options: object) => Promise<T>,
  ): Promise<T> => {
    const { module, address: active } = await ready(extension);
    if (active !== address) throw wrongAccount(label, address);
    const answer = await ask(label, () =>
      request(module, { address, networkPassphrase: Networks.TESTNET }),
    );
    if (answer.signerAddress && answer.signerAddress !== address) {
      throw wrongAccount(label, address);
    }
    return answer;
  };
  const wallet = checked(
    { kind, label, address },
    {
      signMessage: async (text) =>
        (await sign((module, options) => module.signMessage(text, options))).signedMessage,
      signTransaction: async (xdr) =>
        (await sign((module, options) => module.signTransaction(xdr, options))).signedTxXdr,
    },
  );
  wallets.set(`${kind} ${address}`, wallet);
  return wallet;
}

/**
 * Makes sure the extension is there and uses the test network, and says which account it uses now.
 *
 * It only opens a window if its owner has to allow something or unlock it. So this can run before
 * every signature, and notices when they have switched since the last one.
 */
async function ready(extension: Extension): Promise<{ module: ModuleInterface; address: string }> {
  const { label, testNetwork } = extension;
  const module = await load(extension.open());
  if (!(await isInstalled(extension, module))) {
    throw new WalletError(
      "not-installed",
      `${label} isn't in this browser, or it is turned off. Install it, then reload this page.`,
    );
  }
  const { address } = await ask(label, () => module.getAddress());
  const network = await networkOf(extension, module);
  if (network !== null && network !== Networks.TESTNET) {
    throw new WalletError(
      "wrong-network",
      `${label} isn't on Stellar's test network. In ${label}, ${testNetwork}. Then try again here.`,
    );
  }
  return { module, address };
}

function isInstalled(extension: Extension, module: ModuleInterface): boolean | Promise<boolean> {
  return extension.isInstalled?.() ?? module.isAvailable().catch(() => false);
}

/**
 * The network an extension is on, or null if it doesn't say. That is safe: a transaction signed for
 * another network is refused when its signature is checked, and a signed sentence has no network.
 */
async function networkOf(extension: Extension, module: ModuleInterface): Promise<string | null> {
  try {
    const answer = await (extension.getNetwork?.() ?? module.getNetwork());
    const { networkPassphrase } = answer as { networkPassphrase?: unknown };
    return typeof networkPassphrase === "string" ? networkPassphrase : null;
  } catch {
    return null;
  }
}

/** Passes a request on, and turns whatever the extension throws into words its owner can use. */
async function ask<T>(label: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (cause) {
    const { code, message } = (cause ?? {}) as { code?: unknown; message?: unknown };
    const words = String(message);
    // SEP-43 gives a refusal the code -4 and most other browser wallets 4001. xBull has only words.
    if (code === -4 || code === 4001 || /\b(reject|den[iy]|declin|cancel)/i.test(words)) {
      throw new WalletError(
        "declined",
        `The request was closed or declined in ${label}. Nothing was signed.`,
        { cause },
      );
    }
    if (/\block(ed)?\b/i.test(words)) {
      throw new WalletError("failed", `${label} is locked. Unlock it, then try again.`, { cause });
    }
    throw new WalletError(
      "failed",
      `${label} couldn't do this. Open it and check that it is unlocked and up to date, then try again.`,
      { cause },
    );
  }
}

const wrongAccount = (label: string, address: string) =>
  new WalletError(
    "wrong-account",
    `${label} is using a different account now. Switch it back to ${short(address)}, or connect ${label} again to use the new one.`,
  );
