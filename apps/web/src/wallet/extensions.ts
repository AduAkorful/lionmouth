/**
 * Wallets that live in the browser as extensions. Each one is reached through its own part of the
 * Stellar Wallets Kit, which is only fetched once someone needs it.
 *
 * Every answer needs a SEP-53 signature by the account's own key, and all of this runs on the test
 * network. We only send people to wallets whose own code or documentation shows that they do both. Any
 * other wallet is there for those who have it already. If it signs something else, `checked` notices.
 */
import type { ModuleInterface } from "@creit.tech/stellar-wallets-kit/types";
import { Networks, StrKey } from "@stellar/stellar-sdk";

import { ask, wrongAccount } from "./ask.ts";
import { WalletError } from "./error.ts";
import { load } from "./load.ts";
import { checked, type Wallet } from "./wallet.ts";

export interface WalletOption {
  id: string;
  label: string;
  /** The address of a picture, or null if there is none. */
  icon: string | null;
  installed: boolean;
  /** Null if we don't send anyone there. */
  installUrl: string | null;
  /** Why it can't sign for a vault, in a few words. Null if we know of no reason. */
  lacks: string | null;
  /** What a link starts with that opens its app on a phone, or null if we know of no such app. */
  phoneApp: string | null;
}

interface Extension {
  id: string;
  label: string;
  /** Null for a wallet that is only shown to someone who has it. */
  installUrl: string | null;
  /** How its owner gets to the test network, in the wallet's own words, after "In Varial, ". */
  testNetwork?: string;
  /** See `Wallet`. Only for one whose own code we have read. */
  isSteady?: boolean;
  /** Fetches the kit's code for it. */
  open: () => Promise<ModuleInterface>;
  /** See `WalletOption`. The app has to sign the same two things through WalletConnect. */
  phoneApp?: string;
  /** See `WalletOption`. */
  lacks?: string;
  /** Whether it left any trace on the page. If not, its code isn't fetched only to hear that. */
  isWorthAsking?: () => boolean;
  /** For when the kit's own answer isn't the one we need. */
  isInstalled?: () => boolean;
  /** For when the extension can tell its network but the kit doesn't ask. */
  getNetwork?: () => Promise<unknown> | undefined;
}

/** What some extensions put on the page. */
interface Page {
  xBullSDK?: unknown;
  $onekey?: { stellar?: { getNetwork?: () => Promise<unknown> } };
  hanaWallet?: { stellar?: unknown };
  kleverWallet?: { stellar?: unknown };
  bitkeep?: { stellar?: unknown };
  dcentStellarProvider?: unknown;
  FordefiProviders?: { StellarProvider?: unknown };
  cactuslink_stellar?: unknown;
  ethereum?: unknown;
  rabet?: unknown;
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
    // From its source: github.com/stellar/freighter, signBlob.ts signs with the Stellar SDK's Keypair.
    isSteady: true,
    // From its source: github.com/stellar/freighter-mobile, docs/walletconnect-rpc-methods.md.
    phoneApp: "freighterwallet://",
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
  {
    id: "lobstr",
    label: "LOBSTR",
    installUrl: null,
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/lobstr")).LobstrModule(),
  },
  {
    id: "hana",
    label: "Hana",
    installUrl: null,
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/hana")).HanaModule(),
    isWorthAsking: () => page().hanaWallet?.stellar !== undefined,
  },
  {
    id: "klever",
    label: "Klever",
    installUrl: null,
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/klever")).KleverModule(),
    isWorthAsking: () => page().kleverWallet?.stellar !== undefined,
  },
  {
    id: "bitget",
    label: "Bitget",
    installUrl: null,
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/bitget")).BitgetModule(),
    isWorthAsking: () => page().bitkeep?.stellar !== undefined,
  },
  {
    id: "dcent",
    label: "D'CENT",
    installUrl: null,
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/dcent")).DcentModule(),
    isWorthAsking: () => page().dcentStellarProvider !== undefined,
  },
  {
    id: "fordefi",
    label: "Fordefi",
    installUrl: null,
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/fordefi")).FordefiModule(),
    isWorthAsking: () => page().FordefiProviders?.StellarProvider !== undefined,
  },
  {
    id: "cactuslink",
    label: "Cactus Link",
    installUrl: null,
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/cactuslink")).CactusLinkModule(),
    isWorthAsking: () => page().cactuslink_stellar !== undefined,
  },
  {
    id: "metamask",
    label: "MetaMask",
    installUrl: null,
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/metamask")).MetaMaskModule(),
    isWorthAsking: () => page().ethereum !== undefined,
    lacks: "No test network",
  },
  {
    id: "rabet",
    label: "Rabet",
    installUrl: null,
    open: async () =>
      new (await import("@creit.tech/stellar-wallets-kit/modules/rabet")).RabetModule(),
    isWorthAsking: () => page().rabet !== undefined,
    lacks: "Can't sign text",
  },
];

const wallets = new Map<string, Wallet>();

/**
 * Every wallet in this browser, then those that someone could get. Some only know that they are missing
 * after waiting for two seconds. `patience` says how many milliseconds each may take, and one that needs
 * longer counts as missing.
 */
export async function list(patience = Infinity): Promise<WalletOption[]> {
  const options = await Promise.all(EXTENSIONS.map((extension) => lookFor(extension, patience)));
  const place = ({ installed, lacks }: WalletOption) => (lacks ? 2 : installed ? 0 : 1);
  return options.filter((option) => option !== null).sort((a, b) => place(a) - place(b));
}

async function lookFor(extension: Extension, patience: number): Promise<WalletOption | null> {
  const { id, label, installUrl, lacks = null, phoneApp = null } = extension;
  if (extension.isWorthAsking?.() === false) return null;
  const module = await load(extension.open());
  const installed = await Promise.race([
    isInstalled(extension, module),
    ...(patience < Infinity ? [after(patience, false)] : []),
  ]);
  if (!installed && installUrl === null) return null;
  return { id, label, icon: module.productIcon, installed, installUrl, lacks, phoneApp };
}

/** Asks an extension to share its address. Its owner may have to allow that first. */
export async function connect(id: string): Promise<Wallet> {
  const extension = EXTENSIONS.find((extension) => extension.id === id && !extension.lacks);
  if (!extension) throw new WalletError("failed", "Lionmouth can't use this wallet.");
  const { address } = await ready(extension);
  if (!StrKey.isValidEd25519PublicKey(address)) {
    throw new WalletError(
      "failed",
      `This ${extension.label} account can't sign for a multisig. Pick another account in it, then try again.`,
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
  const { id: kind, label, isSteady = false } = extension;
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
    { kind, label, address, isSteady },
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
  const { label, testNetwork = "pick the test network" } = extension;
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

const after = <T>(milliseconds: number, value: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), milliseconds));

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
