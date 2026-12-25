import { createECDH, randomBytes } from "node:crypto";

import type { GameView, SetupReply, VaultView, WalletView } from "@lionmouth/shared";
import { Keypair } from "@stellar/stellar-sdk";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readConfig } from "../src/config.ts";
import { Unavailable } from "../src/errors.ts";
import { createApp } from "../src/http/app.ts";
import { rateLimit, visitorAt } from "../src/http/rate-limit.ts";
import { startBackend } from "./backend.ts";
import { FakeStellar, keys, VAULT } from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;
let app: Hono;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar();
  backend = startBackend(stellar);
  app = backend.app;
});
afterEach(() => vi.useRealTimers());

const post = (body: string, vault = VAULT) =>
  app.request(`/api/vaults/${vault}/calls`, { method: "POST", body });
const code = async (reply: Response) =>
  [reply.status, ((await reply.json()) as { error: { code: string } }).error.code] as const;

describe("the web server", () => {
  it("shows a vault to any page", async () => {
    const reply = await app.request(`/api/vaults/${VAULT}`, {
      headers: { Origin: "https://a.example" },
    });
    expect(reply.status).toBe(200);
    expect(reply.headers.get("Access-Control-Allow-Origin")).toBe("*");
    // The app tells the time by it, and can't read it otherwise when it comes from another address.
    expect(reply.headers.get("Access-Control-Expose-Headers")).toBe("Date");
    expect(((await reply.json()) as VaultView).id).toBe(VAULT);
  });

  it("explains what it can't find", async () => {
    expect(await code(await app.request("/api/vaults/nonsense"))).toEqual([404, "NotAVault"]);
    expect(await code(await app.request("/api/other"))).toEqual([404, "NotFound"]);
    expect(await code(await app.request("/other"))).toEqual([404, "NotFound"]);
    expect((await app.request("/api/health")).status).toBe(200);
  });

  it("passes on the vault's refusals", async () => {
    const id = stellar.ask();
    const seals = [await stellar.prepare(id, "Ama"), await stellar.prepare(id, "Ama")];
    const [first, second] = seals.map((seal) =>
      JSON.stringify({ transaction: stellar.sign(() => stellar.seal(id, "Ama", seal)) }),
    );
    expect((await post(first!)).status).toBe(200);
    expect(await code(await post(second!))).toEqual([409, "AlreadySealed"]);
  });

  it.each([
    ["nothing", ""],
    ["text", "hello"],
    ["a missing field", "{}"],
    ["an extra field", JSON.stringify({ transaction: "AAAA", fee: 1 })],
    ["something that isn't base64", JSON.stringify({ transaction: "%" })],
  ])("refuses %s without asking Stellar", async (_, body) => {
    expect(await code(await post(body))).toEqual([400, "BadRequest"]);
    expect(stellar.calls.standing).toBe(0);
  });

  it("refuses a very large request", async () => {
    const largest = 48 * 1024;
    expect(await code(await post("x".repeat(largest)))).toEqual([400, "BadRequest"]);
    expect(await code(await post("x".repeat(largest + 1)))).toEqual([413, "TooLarge"]);
  });

  it("keeps the details of its own failures to itself", async () => {
    stellar.readerDown = true;
    const reply = await app.request(`/api/vaults/${VAULT}`);
    expect(reply.status).toBe(502);
    expect(await reply.text()).not.toContain("fetch failed");
    vi.spyOn(stellar, "check").mockRejectedValue(new Unavailable("Too many calls are waiting."));
    expect(await code(await app.request(`/api/vaults/${VAULT}`))).toEqual([503, "Unavailable"]);
  });

  it("says that an invite, a seat or a reminder is saved only once it is", async () => {
    let works = false;
    const saved = vi.fn(async () => {
      if (!works) throw new Unavailable("Lionmouth couldn't save this. Please try again.");
    });
    const app = createApp(backend, () => "someone", { saved });
    const signers = ["Ama", "Kofi", "Esi"].map((name) => ({ name, wallet: null }));
    const terms = {
      ...{ name: "Studio money", signers, needed: 2, wait: 60, assets: ["XLM"] },
      ...{ payees: [{ name: "Acme", wallet: VAULT }], contracts: [] },
    };
    const propose = () =>
      app.request("/api/setups", { method: "POST", body: JSON.stringify({ terms }) });
    expect(await code(await propose())).toEqual([503, "Unavailable"]);
    works = true;
    const reply = await propose();
    expect(reply.status).toBe(201);
    const { setup, ownerCode } = (await reply.json()) as SetupReply;
    expect(saved).toHaveBeenCalledTimes(2);

    const path = `/api/setups/${setup.id}`;
    const headers = { Authorization: `Bearer ${ownerCode}` };
    await app.request(path);
    await app.request(`${path}/seats`, { method: "POST", body: "{}" });
    await app.request(`/api/vaults/${VAULT}`);
    expect(saved).toHaveBeenCalledTimes(2);
    await app.request(`${path}/seats/0`, { method: "DELETE", headers });
    expect(saved).toHaveBeenCalledTimes(3);
    const keys = createECDH("prime256v1");
    const device = {
      endpoint: "https://fcm.googleapis.com/fcm/send/1",
      p256dh: keys.generateKeys("base64url"),
      auth: randomBytes(16).toString("base64url"),
    };
    const body = JSON.stringify({ wallet: Keypair.random().publicKey(), device, on: true });
    expect((await app.request("/api/reminders", { method: "PUT", body })).status).toBe(204);
    expect(saved).toHaveBeenCalledTimes(4);
  });

  it("allows each visitor a fair share, by the minute and by the hour", async () => {
    const start = Date.UTC(2026, 11, 1);
    vi.useFakeTimers({ now: start, toFake: ["Date"] });
    let who = "a";
    app = createApp(backend, () => who);
    const send = () => post(JSON.stringify({ transaction: "%" }));
    const sendAll = async () => {
      let count = 0;
      while ((await send()).status !== 429) count += 1;
      return count;
    };
    const counts: number[] = [];
    for (let minute = 0; minute < 5; minute += 1) {
      vi.setSystemTime(start + minute * 60_000);
      counts.push(await sendAll());
    }
    // A hundred in an hour, or one visitor could spend all our money in minutes.
    expect(counts).toEqual([30, 30, 30, 10, 0]);
    const refused = await send();
    expect(refused.headers.get("Retry-After")).toBe(String(56 * 60));
    expect(await refused.json()).toEqual({
      error: { code: "TooMany", message: "That was a lot at once. Please wait 56 minutes." },
    });
    who = "b";
    expect((await send()).status).toBe(400);
    who = "a";
    vi.setSystemTime(start + 3_600_000);
    expect((await send()).status).toBe(400);
  });

  it("lists a wallet's vaults, and refuses what isn't a wallet", async () => {
    stellar.ask();
    await backend.vaults.view(VAULT);
    const reply = await app.request(`/api/wallets/${keys.Ama.publicKey()}/vaults`);
    expect(((await reply.json()) as WalletView).vaults.map(({ id }) => id)).toEqual([VAULT]);
    const wrong = await app.request(`/api/wallets/${VAULT}/vaults`);
    expect(await code(wrong)).toEqual([400, "BadRequest"]);
  });

  it("starts counting again when the time is over", async () => {
    let now = 59;
    const limit = rateLimit(
      1,
      60,
      () => "a",
      () => now,
    );
    const next = vi.fn(async () => {});
    const context = { header: () => {}, json: () => "refused" } as never;
    await limit(context, next);
    expect(await limit(context, next)).toBe("refused");
    now = 60;
    await limit(context, next);
    expect(next).toHaveBeenCalledTimes(2);
  });
});

describe("telling visitors apart", () => {
  it.each([
    ["192.0.2.7", "192.0.2.7"],
    ["::ffff:192.0.2.7", "::ffff:192.0.2.7"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2"],
    ["2001:db8:1:2::9", "2001:db8:1:2"],
    ["2001:db8::9", "2001:db8:0:0"],
    ["::1", "0:0:0:0"],
    ["unknown", "unknown"],
  ])("knows %s as %s", (address, visitor) => {
    expect(visitorAt(address)).toBe(visitor);
  });
});

describe("live updates", () => {
  it("arrive one by one, while every other answer is made smaller", async () => {
    const accepted = { headers: { "Accept-Encoding": "gzip" } };
    for (let i = 0; i < 5; i += 1) stellar.ask();
    await backend.vaults.refresh(VAULT);
    const answer = await app.request(`/api/vaults/${VAULT}`, accepted);
    expect(answer.headers.get("Content-Encoding")).toBe("gzip");
    const text = new Response(answer.body!.pipeThrough(new DecompressionStream("gzip")));
    expect(((await text.json()) as VaultView).questions).toHaveLength(5);

    const live = await app.request(`/api/vaults/${VAULT}/live`, accepted);
    expect(live.headers.get("Content-Encoding")).toBeNull();
    await live.body!.cancel();
  });

  it("sends the vault at once, then again after each change, and ends when the server stops", async () => {
    const reply = await app.request(`/api/vaults/${VAULT}/live`);
    expect(reply.headers.get("Content-Type")).toContain("text/event-stream");
    const updates = readUpdates(reply);
    expect((await updates.next()).value).toHaveLength(0);

    stellar.ask();
    await backend.vaults.refresh(VAULT);
    expect((await updates.next()).value).toHaveLength(1);

    backend.live.close();
    expect((await updates.next()).done).toBe(true);
  });

  async function* readUpdates(reply: Response) {
    let text = "";
    for await (const chunk of reply.body!.pipeThrough(new TextDecoderStream())) {
      text += chunk;
      const events = text.split("\n\n");
      text = events.pop() ?? "";
      for (const event of events) {
        const data = /^event: vault\ndata: (.*)$/m.exec(event)?.[1];
        if (data) yield (JSON.parse(data) as VaultView).questions;
      }
    }
  }
});

describe("readConfig", () => {
  it("needs no settings", () => {
    expect(readConfig({})).toMatchObject({ PORT: 8787, VISITOR_HEADER: "" });
  });

  it("explains a wrong setting", () => {
    expect(() => readConfig({ PORT: "many" })).toThrow("PORT");
    expect(() => readConfig({ VAULT_CODE: "abc" })).toThrow("64 hex");
  });

  it("lets visitors rob a vault that is there for it", async () => {
    const started = await app.request("/api/thief", { method: "POST" });
    expect(started.status).toBe(201);
    const { id } = (await started.json()) as GameView;
    const seen = await app.request(`/api/thief/${id}`);
    expect([seen.status, ((await seen.json()) as GameView).vault]).toEqual([200, null]);
    const attack = (body: unknown, game = id) =>
      app.request(`/api/thief/${game}/attacks`, { method: "POST", body: JSON.stringify(body) });
    expect(await code(await attack({ kind: "zero" }))).toEqual([409, "NotReady"]);
    expect(await code(await attack({ kind: "zero" }, "0".repeat(32)))).toEqual([404, "NoGame"]);
    for (const body of [
      {},
      { kind: "other" },
      { kind: "key", to: [1] },
      { kind: "bill" },
      { kind: "bill", to: [] },
      { kind: "bill", to: [1, 1] },
      { kind: "bill", to: [3] },
      { kind: "bill", to: [-1] },
      { kind: "bill", to: [0.5] },
    ]) {
      expect(await code(await attack(body)), JSON.stringify(body)).toEqual([400, "BadRequest"]);
    }
  });

  it("gives nobody all the vaults of the demo", async () => {
    const replies = [];
    for (let i = 0; i < 7; i += 1) {
      replies.push((await app.request("/api/thief", { method: "POST" })).status);
    }
    expect(replies).toEqual([...Array<number>(6).fill(201), 429]);
  });
});
