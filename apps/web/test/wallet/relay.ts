import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { WebSocket, WebSocketServer } from "ws";

interface Request {
  id: number;
  method: string;
  params?: Record<string, unknown>;
}
interface Message {
  topic: string;
  message: string;
  publishedAt: number;
}

/**
 * Stands in for the server that WalletConnect runs. It passes sealed messages on to whoever asked for
 * their topic, and keeps them for whoever asks later. What it answers follows
 * https://specs.walletconnect.com/2.0/specs/servers/relay/relay-server-rpc.
 */
export async function startRelay() {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const asked = new Map<string, Set<WebSocket>>();
  const kept: Message[] = [];
  /** The project ID in each address that connected. */
  const projects: (string | null)[] = [];
  let lastId = 1;

  const push = (to: WebSocket, data: Message) => {
    const params = { id: data.topic, data };
    to.send(JSON.stringify({ id: lastId++, jsonrpc: "2.0", method: "irn_subscription", params }));
  };
  const subscribe = (who: WebSocket, topic: string) => {
    asked.set(topic, (asked.get(topic) ?? new Set()).add(who));
    for (const message of kept) if (message.topic === topic) push(who, message);
  };
  const publish = (from: WebSocket, topic: unknown, message: unknown) => {
    const sent = { topic: String(topic), message: String(message), publishedAt: Date.now() };
    kept.push(sent);
    for (const who of asked.get(sent.topic) ?? []) if (who !== from) push(who, sent);
  };

  const answer = (who: WebSocket, { method, params = {} }: Request): unknown => {
    const topics = (params["topics"] ?? []) as string[];
    switch (method) {
      case "irn_publish":
        publish(who, params["topic"], params["message"]);
        return true;
      case "wc_proposeSession":
        subscribe(who, String(params["pairingTopic"]));
        publish(who, params["pairingTopic"], params["sessionProposal"]);
        return true;
      case "wc_approveSession":
        subscribe(who, String(params["sessionTopic"]));
        publish(who, params["pairingTopic"], params["sessionProposalResponse"]);
        publish(who, params["sessionTopic"], params["sessionSettlementRequest"]);
        return true;
      case "irn_subscribe":
        // The answer has to arrive before the first message does.
        setTimeout(() => subscribe(who, String(params["topic"])));
        return params["topic"];
      case "irn_batchSubscribe":
        setTimeout(() => topics.forEach((topic) => subscribe(who, topic)));
        return topics;
      case "irn_batchFetchMessages":
        return { messages: kept.filter(({ topic }) => topics.includes(topic)), hasMore: false };
      default:
        return true;
    }
  };

  server.on("connection", (who, { url }) => {
    projects.push(new URL(url ?? "/", "ws://relay").searchParams.get("projectId"));
    who.on("message", (data) => {
      const request = JSON.parse(String(data)) as Request;
      if (!request.method) return;
      const result = answer(who, request);
      who.send(JSON.stringify({ id: request.id, jsonrpc: "2.0", result }));
    });
    who.on("close", () => asked.forEach((everyone) => everyone.delete(who)));
  });

  return {
    url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`,
    projects,
    /** Everything it could read, to show that it can't read much. */
    kept,
    async stop() {
      for (const who of server.clients) who.terminate();
      server.close();
      await once(server, "close");
    },
  };
}
