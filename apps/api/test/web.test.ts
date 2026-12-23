import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/http/app.ts";
import { serveWeb } from "../src/http/web.ts";
import { startBackend } from "./backend.ts";
import { FakeStellar } from "./stellar.ts";

let folder: string;
let app: Hono;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "lionmouth-"));
  const web = join(folder, "dist");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), "<title>Lionmouth</title>");
  writeFileSync(join(web, "mark.svg"), "<svg/>");
  writeFileSync(join(web, "assets", "index-abc123.js"), "start()");
  writeFileSync(join(folder, "secret.txt"), "secret");
  const { vaults, setups, games, live } = startBackend(new FakeStellar());
  app = createApp(vaults, setups, games, live, () => "someone", serveWeb(web));
});
afterEach(() => rmSync(folder, { recursive: true }));

describe("the app's own files", () => {
  it.each(["/", "/vaults", "/v/CABC/payments/3", `/join/${"0".repeat(32)}`, "/index.html"])(
    "shows the app at %s, and always the newest one",
    async (path) => {
      const reply = await app.request(path);
      expect([reply.status, await reply.text()]).toEqual([200, "<title>Lionmouth</title>"]);
      expect(reply.headers.get("Content-Type")).toContain("text/html");
      expect(reply.headers.get("Cache-Control")).toBe("no-cache");
    },
  );

  it("lets browsers keep files whose names change with their contents", async () => {
    const script = await app.request("/assets/index-abc123.js");
    expect(await script.text()).toBe("start()");
    expect(script.headers.get("Content-Type")).toContain("javascript");
    expect(script.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    const mark = await app.request("/mark.svg");
    expect(mark.headers.get("Cache-Control")).toBe("no-cache");
  });

  it("never answers with the app where something else was asked for", async () => {
    const asked = ["/api", "/api/", "/api/nothing", "/api/vaults", "/assets/old-123.js", "/a.txt"];
    for (const path of asked) {
      const reply = await app.request(path);
      expect([path, reply.status]).toEqual([path, 404]);
      expect(await reply.json()).toMatchObject({ error: { code: "NotFound" } });
    }
    expect((await app.request("/vaults", { method: "POST" })).status).toBe(404);
  });

  it.each(["/../secret.txt", "/..%2fsecret.txt", "/%2e%2e/secret.txt", "/assets/../../secret.txt"])(
    "keeps everything outside its folder to itself: %s",
    async (path) => {
      expect(await (await app.request(path)).text()).not.toBe("secret");
    },
  );

  it("tells browsers what a page may do", async () => {
    for (const path of ["/", "/join/x", "/assets/index-abc123.js", "/api/health"]) {
      const { headers } = await app.request(path);
      const policy = new Map(
        headers
          .get("Content-Security-Policy")!
          .split("; ")
          .map((rule) => [rule.split(" ")[0]!, rule.split(" ").slice(1)]),
      );
      expect(policy.get("default-src")).toEqual(["'self'"]);
      expect(policy.get("script-src")).toEqual(["'self'"]);
      expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
      expect(policy.get("connect-src")).toEqual([
        "'self'",
        "https://soroban-testnet.stellar.org",
        "https://horizon-testnet.stellar.org",
        "https://friendbot.stellar.org",
        "https://api.drand.sh",
      ]);
      expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(headers.get("Referrer-Policy")).toBe("no-referrer");
    }
  });

  it("does without the app if it isn't built", () => {
    expect(serveWeb(join(folder, "nowhere"))).toBeNull();
  });
});
