import type { VaultView } from "@lionmouth/shared";
import type { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readConfig } from "../src/config.ts";
import { Unavailable } from "../src/errors.ts";
import { createApp } from "../src/http/app.ts";
import { rateLimit } from "../src/http/rate-limit.ts";
import { startBackend } from "./backend.ts";
import { FakeStellar, VAULT } from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;
let app: Hono;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar();
  backend = startBackend(stellar);
  app = createApp(backend.vaults, backend.live, () => "someone");
});

const post = (body: string, vault = VAULT) =>
  app.request(`/vaults/${vault}/calls`, { method: "POST", body });
const code = async (reply: Response) =>
  [reply.status, ((await reply.json()) as { error: { code: string } }).error.code] as const;

describe("the web server", () => {
  it("shows a vault to any page", async () => {
    const reply = await app.request(`/vaults/${VAULT}`, {
      headers: { Origin: "https://a.example" },
    });
    expect(reply.status).toBe(200);
    expect(reply.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(((await reply.json()) as VaultView).id).toBe(VAULT);
  });

  it("explains what it can't find", async () => {
    expect(await code(await app.request("/vaults/nonsense"))).toEqual([404, "NotAVault"]);
    expect(await code(await app.request("/other"))).toEqual([404, "NotFound"]);
  });

  it("passes on the vault's refusals", async () => {
    const id = stellar.ask();
    const seals = [await stellar.prepare(id, "Ama"), await stellar.prepare(id, "Ama")];
    const [first, second] = seals.map((seal) =>
      JSON.stringify({
        type: "seal",
        question: id,
        signer: seal.signer,
        hash: Buffer.from(seal.hash).toString("hex"),
        signature: Buffer.from(seal.signature).toString("hex"),
        locked: new TextDecoder().decode(seal.locked),
      }),
    );
    expect((await post(first!)).status).toBe(200);
    expect(await code(await post(second!))).toEqual([409, "AlreadySealed"]);
  });

  it.each([
    ["nothing", ""],
    ["text", "hello"],
    ["an unknown call", JSON.stringify({ type: "open" })],
    ["a missing field", JSON.stringify({ type: "seal", question: 1 })],
    ["an extra field", JSON.stringify({ type: "transaction", transaction: "AAAA", fee: 1 })],
    ["something that isn't base64", JSON.stringify({ type: "transaction", transaction: "%" })],
  ])("refuses %s without asking Stellar", async (_, body) => {
    expect(await code(await post(body))).toEqual([400, "BadRequest"]);
    expect(stellar.calls.vault).toBe(0);
  });

  it("refuses a very large request", async () => {
    expect(await code(await post("x".repeat(40_000)))).toEqual([413, "TooLarge"]);
  });

  it("keeps the details of its own failures to itself", async () => {
    stellar.readerDown = true;
    const reply = await app.request(`/vaults/${VAULT}`);
    expect(reply.status).toBe(502);
    expect(await reply.text()).not.toContain("fetch failed");
    vi.spyOn(stellar, "check").mockRejectedValue(new Unavailable("Too many calls are waiting."));
    expect(await code(await app.request(`/vaults/${VAULT}`))).toEqual([503, "Unavailable"]);
  });

  it("allows each visitor a fair share", async () => {
    let who = "a";
    app = createApp(backend.vaults, backend.live, () => who);
    const send = () => post(JSON.stringify({ type: "transaction", transaction: "%" }));
    for (let i = 0; i < 30; i += 1) expect((await send()).status).toBe(400);
    const refused = await send();
    expect(refused.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(await code(refused)).toEqual([429, "TooMany"]);
    who = "b";
    expect((await send()).status).toBe(400);
  });

  it("starts counting again each minute", async () => {
    let now = 59;
    const limit = rateLimit(
      1,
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

describe("live updates", () => {
  it("sends the vault at once, then again after each change, and ends when the server stops", async () => {
    const reply = await app.request(`/vaults/${VAULT}/live`);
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
    expect(readConfig({})).toMatchObject({ PORT: 8787, BEHIND_PROXY: false });
  });

  it("explains a wrong setting", () => {
    expect(() => readConfig({ PORT: "many" })).toThrow("PORT");
    expect(() => readConfig({ VAULT_CODE: "abc" })).toThrow("64 hex");
    expect(() => readConfig({ BEHIND_PROXY: "perhaps" })).toThrow("BEHIND_PROXY");
  });
});
