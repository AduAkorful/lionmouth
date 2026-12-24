import type { Keypair } from "@stellar/stellar-sdk";
import { SignClient } from "@walletconnect/sign-client";

import { sign } from "./transaction.ts";

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
export const REFUSED = { code: 5000, message: "User rejected the request" };

/** What a wallet's app shares when someone accepts, and what it says to a request. */
export interface Habits {
  name: string;
  networks: string[];
  methods: string[];
  opensWith?: string;
  accepts: boolean;
  answer: (method: string, params: Record<string, string>) => object | Promise<object>;
}

/** Signs like Varial's app, whose source says what it answers. */
export const varialApp = (key: Keypair): Habits => ({
  name: "Varial",
  networks: ["testnet"],
  methods: ["stellar_signXDR", "stellar_signMessage"],
  opensWith: "freighterwallet://",
  accepts: true,
  answer: (method, params) =>
    method === "stellar_signMessage"
      ? { signature: base64(key.signMessage(params["message"]!)) }
      : { signedXDR: sign(params["xdr"]!, key) },
});

/** Stands in for a wallet on a phone. It speaks the real protocol, with WalletConnect's own library. */
export async function startPhone(relayUrl: string, key: Keypair, habits = varialApp(key)) {
  const client = await SignClient.init({
    projectId: "phone",
    relayUrl,
    logger: "silent",
    telemetryEnabled: false,
    customStoragePrefix: `phone-${key.publicKey()}-${Math.random()}`,
    metadata: {
      name: habits.name,
      description: "A stand-in",
      url: "https://wallet.test",
      icons: [],
      ...(habits.opensWith && { redirect: { native: habits.opensWith } }),
    },
  });
  /** Who asked to connect, as the phone would show it. */
  const askedBy: string[] = [];
  const requests: { method: string; params: Record<string, string> }[] = [];
  const ended: string[] = [];

  client.on("session_proposal", async ({ id, params }) => {
    askedBy.push(params.proposer.metadata.name);
    if (!habits.accepts) return client.reject({ id, reason: REFUSED });
    const chains = habits.networks.map((network) => `stellar:${network}`);
    const accounts = chains.map((chain) => `${chain}:${key.publicKey()}`);
    const { acknowledged } = await client.approve({
      id,
      namespaces: { stellar: { chains, accounts, methods: habits.methods, events: [] } },
    });
    await acknowledged();
  });
  client.on("session_request", async ({ topic, id, params: { request } }) => {
    requests.push(request);
    const jsonrpc = "2.0";
    try {
      const result = await habits.answer(request.method, request.params);
      await client.respond({ topic, response: { id, jsonrpc, result } });
    } catch (error) {
      await client.respond({ topic, response: { id, jsonrpc, error: error as typeof REFUSED } });
    }
  });
  client.on("session_delete", ({ topic }) => void ended.push(topic));

  return {
    askedBy,
    requests,
    ended,
    /** Scans the code, or opens the link. */
    open: (link: string) => client.pair({ uri: link }),
    /** Ends every connection from the phone's side. */
    async hangUp() {
      for (const topic of client.session.keys) {
        await client.disconnect({ topic, reason: { code: 6000, message: "User disconnected." } });
      }
    },
    stop: () => client.core.relayer.transportClose(),
  };
}
