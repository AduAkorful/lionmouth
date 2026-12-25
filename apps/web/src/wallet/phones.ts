/**
 * Wallets on a phone, reached through WalletConnect. The page shows a link as a code to scan, or opens
 * it if it is on the phone itself. After that the two talk through a server that WalletConnect runs. It
 * only passes messages on: they are sealed with a key that is in the link.
 *
 * Nothing a phone returns is trusted. `checked` looks at every signature, as for any other wallet.
 */
import type { SignClient } from "@walletconnect/sign-client";
import { StrKey } from "@stellar/stellar-sdk";

import { api } from "../data/api.ts";
import { ask, wrongAccount } from "./ask.ts";
import { WalletError } from "./error.ts";
import { load } from "./load.ts";
import { slot } from "./slot.ts";
import { checked, type Wallet } from "./wallet.ts";

export const PHONE = "phone";

const TESTNET = "stellar:testnet";
const SIGN_TEXT = "stellar_signMessage";
const SIGN_TRANSACTION = "stellar_signXDR";
/** Varial's app signs no text that is longer than this. */
const LONG_TEXT = 1_024;
/** How long the server that passes messages on may take to answer at all. */
const PATIENCE = 20_000;
const MAX_LABEL = 24;

type Client = Awaited<ReturnType<typeof SignClient.init>>;
type Session = ReturnType<Client["session"]["get"]>;

/** A phone wallet that accepted, as this browser remembers it. */
interface Phone {
  address: string;
  /** WalletConnect's own name for the connection. */
  topic: string;
  /** What the wallet calls itself. */
  label: string;
  /** Opens its app, if that is on the same phone as this page. */
  app: string | null;
}

export interface Pairing {
  /** True if the wallet is on the phone that shows this page, so it can be opened with a link. */
  here: boolean;
  /** What a link to the wallet's app starts with, if we know which app it is. */
  app: string | null;
  /** Gives up. If the phone still accepts after that, it is told that the connection is over. */
  signal: AbortSignal;
}

const remembered = slot("localStorage", "lionmouth.phones");
const wallets = new Map<string, Wallet>();
let gone = () => {};
let client: Promise<Client> | null = null;

/** Calls back when a phone has ended a connection. */
export function onGone(listener: () => void): void {
  gone = listener;
}

/** Whether this server has what WalletConnect asks for. If it can't be asked, the answer is no. */
export async function available(): Promise<boolean> {
  return (await api.settings().catch(() => null))?.phones != null;
}

/** Every phone this browser is still connected to, the latest first. */
export function list(): Wallet[] {
  return read().map(open);
}

export function find(address: string): Wallet | null {
  const phone = read().find((phone) => phone.address === address);
  return phone ? open(phone) : null;
}

/** Ends a connection from our side. The phone hears about it as soon as it can be reached. */
export function forget(address: string): void {
  const phone = read().find((phone) => phone.address === address);
  if (!phone) return;
  drop(phone.topic);
  void start()
    .then((client) => hangUp(client, phone.topic))
    .catch(() => {});
}

/** Waits for a phone to accept. `show` gets the link that it has to open or scan. */
export async function connect(
  show: (link: string) => void,
  { here, app, signal }: Pairing,
): Promise<Wallet> {
  const client = await start();
  const asked = await soon(
    client.connect({
      optionalNamespaces: {
        stellar: { chains: [TESTNET], methods: [SIGN_TRANSACTION, SIGN_TEXT], events: [] },
      },
    }),
  );
  const approval = asked.approval();
  // Whoever closed the window meanwhile doesn't want this connection any more.
  approval.then(
    ({ topic }) => {
      if (signal.aborted) void hangUp(client, topic);
    },
    () => {},
  );
  const givenUp = new Promise<never>((_, reject) => {
    const stop = () => reject(new WalletError("declined", "You closed the window."));
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
  });
  if (!signal.aborted) show(asked.uri!);
  const session = await Promise.race([approval, givenUp]).catch((cause: unknown) => {
    throw cause instanceof WalletError ? cause : refusal(cause);
  });

  let phone: Phone;
  try {
    phone = phoneOf(session, here, app);
  } catch (flaw) {
    void hangUp(client, session.topic);
    throw flaw;
  }
  const before = read();
  write([phone, ...before.filter(({ address }) => address !== phone.address)]);
  for (const { address, topic } of before) {
    if (address === phone.address) void hangUp(client, topic);
  }
  return open(phone);
}

/** Why nobody accepted, in words for whoever is waiting. */
function refusal(cause: unknown): WalletError {
  const { code, message } = (cause ?? {}) as { code?: unknown; message?: unknown };
  // WalletConnect's codes from 5100 on are about networks and requests that a wallet doesn't know.
  if (Number(code) >= 5100) {
    return new WalletError("wrong-network", `This wallet can't be used here. ${CHECK_NETWORK}.`, {
      cause,
    });
  }
  return /expired/i.test(String(message))
    ? new WalletError("failed", "Nobody answered in time. Try again.", { cause })
    : new WalletError("declined", "The connection was declined on the phone.", { cause });
}

const CHECK_NETWORK = "Check that it is on Stellar's test network";

/** What to remember about a wallet that accepted. Throws if it can't sign for a vault. */
function phoneOf(session: Session, here: boolean, app: string | null): Phone {
  const { topic, peer, namespaces } = session;
  const label =
    String(peer.metadata.name ?? "")
      .trim()
      .slice(0, MAX_LABEL) || "Phone wallet";
  const { accounts = [], methods = [] } = namespaces["stellar"] ?? {};
  const address = accounts
    .filter((account) => account.startsWith(`${TESTNET}:`))
    .map((account) => account.slice(TESTNET.length + 1))
    .find((address) => StrKey.isValidEd25519PublicKey(address));
  if (address === undefined) {
    throw new WalletError(
      "wrong-network",
      `${label} didn't share an account on Stellar's test network. Switch it to the test network, then try again.`,
    );
  }
  if (!methods.includes(SIGN_TEXT) || !methods.includes(SIGN_TRANSACTION)) {
    throw new WalletError(
      "failed",
      `${label} can't sign text through WalletConnect, and every answer needs that. Use another wallet.`,
    );
  }
  return { address, topic, label, app: here ? appOf(session, app) : null };
}

/** Not a link to a website, and nothing that could run in this page. */
const APP_LINK = /^(?!javascript|data|vbscript|blob|file|https?)[a-z][a-z0-9+.-]*:\/\//i;

/** Opens the wallet on this connection. What the wallet says about itself is only used if it is safe. */
function appOf({ topic, peer }: Session, known: string | null): string | null {
  const app = known ?? peer.metadata.redirect?.native ?? "";
  if (!APP_LINK.test(app)) return null;
  return `${app}${app.endsWith("/") ? "" : "/"}wc?sessionTopic=${topic}`;
}

/** Always the same object for the same connection. */
function open({ address, topic, label, app }: Phone): Wallet {
  const known = wallets.get(topic);
  if (known) return known;

  const request = async (method: string, params: object): Promise<Record<string, unknown>> => {
    const client = await start();
    if (!client.session.keys.includes(topic)) {
      drop(topic);
      throw new WalletError(
        "not-installed",
        `${label} isn't connected any more. Connect it again, then try once more.`,
      );
    }
    // The phone can stop this page as soon as another app is in front, so the request has to be out.
    const sent = (request: { topic: string }) => {
      if (app && request.topic === topic) window.open(app, "_self", "noopener,noreferrer");
    };
    client.on("session_request_sent", sent);
    try {
      const chain = { topic, chainId: TESTNET, request: { method, params } };
      const answer = await ask(
        label,
        () => client.request<Record<string, unknown>>(chain),
        CHECK_NETWORK,
      );
      if (answer["signerAddress"] && answer["signerAddress"] !== address) {
        throw wrongAccount(label, address);
      }
      return answer;
    } finally {
      client.off("session_request_sent", sent);
    }
  };
  const wallet = checked(
    { kind: PHONE, label, address, isSteady: false, ...(app && { app }) },
    {
      signMessage: async (message) => {
        try {
          return (await request(SIGN_TEXT, { message }))["signature"];
        } catch (cause) {
          const isLong = new TextEncoder().encode(message).length > LONG_TEXT;
          if (!isLong || (cause as WalletError).code !== "failed") throw cause;
          throw new WalletError(
            "failed",
            `This is too long for ${label} on a phone. Open the same account in a wallet on a computer, and sign there.`,
            { cause },
          );
        }
      },
      signTransaction: async (xdr) => (await request(SIGN_TRANSACTION, { xdr }))["signedXDR"],
    },
  );
  wallets.set(topic, wallet);
  return wallet;
}

/** WalletConnect's own code is only fetched for someone who uses it. */
function start(): Promise<Client> {
  client ??= make().catch((error: unknown) => {
    client = null;
    throw error;
  });
  return client;
}

async function make(): Promise<Client> {
  const { phones } = await api.settings();
  if (!phones) {
    throw new WalletError("failed", "This server doesn't support phone wallets. Use another one.");
  }
  const { SignClient } = await load(import("@walletconnect/sign-client"));
  const { origin } = window.location;
  const client = await SignClient.init({
    projectId: phones.projectId,
    relayUrl: phones.relay,
    // What the phone shows about whoever is asking.
    metadata: {
      name: "Lionmouth",
      description: "A multisig where nobody approves someone else's entry.",
      url: origin,
      icons: [`${origin}/apple-touch-icon.png`],
    },
    logger: "silent",
    telemetryEnabled: false,
  });
  const ended = ({ topic }: { topic: string }) => drop(topic);
  client.on("session_delete", ended);
  client.on("session_expire", ended);
  return client;
}

async function hangUp(client: Client, topic: string): Promise<void> {
  const reason = { code: 6000, message: "User disconnected." };
  // It may be over already, or the phone may be out of reach. Then there is nothing left to do.
  await client.disconnect({ topic, reason }).catch(() => {});
}

function soon<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const unreachable = (cause?: unknown) =>
    new WalletError(
      "failed",
      "WalletConnect can't be reached. Check your connection, then try again.",
      { cause },
    );
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(unreachable()), PATIENCE);
  });
  return Promise.race([answer, late])
    .catch((cause: unknown) => {
      throw cause instanceof WalletError ? cause : unreachable(cause);
    })
    .finally(() => clearTimeout(timer));
}

function drop(topic: string): void {
  const before = read();
  const left = before.filter((phone) => phone.topic !== topic);
  if (left.length === before.length) return;
  write(left);
  gone();
}

function write(phones: Phone[]): void {
  remembered.write(phones.length > 0 ? JSON.stringify(phones) : null);
}

function read(): Phone[] {
  try {
    const kept: unknown = JSON.parse(remembered.read() ?? "[]");
    return Array.isArray(kept) ? kept.filter(isPhone) : [];
  } catch {
    return [];
  }
}

function isPhone(value: unknown): value is Phone {
  const { address, topic, label, app } = (value ?? {}) as Record<string, unknown>;
  return (
    typeof address === "string" &&
    StrKey.isValidEd25519PublicKey(address) &&
    typeof topic === "string" &&
    typeof label === "string" &&
    (app === null || (typeof app === "string" && APP_LINK.test(app)))
  );
}
