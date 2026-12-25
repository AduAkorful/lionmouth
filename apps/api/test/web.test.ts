import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SettingsView } from "@lionmouth/shared";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/http/app.ts";
import { serveWeb } from "../src/http/web.ts";
import { startBackend } from "./backend.ts";
import { FakeStellar } from "./stellar.ts";

let folder: string;
let web: string;
let backend: ReturnType<typeof startBackend>;
let app: Hono;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "lionmouth-"));
  web = join(folder, "dist");
  mkdirSync(join(web, "assets"), { recursive: true });
  for (const page of ["index", "how-it-works", "thief", "game", "app"]) {
    writeFileSync(join(web, `${page}.html`), `<title>${page}</title>`);
  }
  writeFileSync(join(web, "mark.svg"), "<svg/>");
  writeFileSync(join(web, "assets", "index-abc123.js"), "start()");
  writeFileSync(join(folder, "secret.txt"), "secret");
  backend = startBackend(new FakeStellar());
  app = createApp(backend, () => "someone", { web: serveWeb(web) });
});
afterEach(() => rmSync(folder, { recursive: true }));

describe("the app's own files", () => {
  it.each([
    ["/", "index"],
    ["/index.html", "index"],
    ["/how-it-works", "how-it-works"],
    ["/how-it-works/x", "app"],
    ["/thief", "thief"],
    ["/thief/0123", "game"],
    ["/vaults", "app"],
    ["/v/CABC/q/3", "app"],
    [`/join/${"0".repeat(32)}`, "app"],
    ["/thieves", "app"],
  ])("shows the page for %s, and always the newest one", async (path, page) => {
    const reply = await app.request(path);
    expect([reply.status, await reply.text()]).toEqual([200, `<title>${page}</title>`]);
    expect(reply.headers.get("Content-Type")).toContain("text/html");
    expect(reply.headers.get("Cache-Control")).toBe("no-cache");
  });

  it("doesn't send a page again that the browser has already", async () => {
    const etag = (await app.request("/vaults")).headers.get("ETag")!;
    const again = await app.request("/vaults", { headers: { "If-None-Match": etag } });
    expect([again.status, await again.text()]).toEqual([304, ""]);
    expect(again.headers.get("Content-Security-Policy")).toContain("default-src 'self'");

    writeFileSync(join(folder, "dist", "app.html"), "<title>newer</title>");
    const newer = await app.request("/vaults", { headers: { "If-None-Match": etag } });
    expect([newer.status, await newer.text()]).toEqual([200, "<title>newer</title>"]);
  });

  it("tells the browser at once what the app will ask for", async () => {
    const vault = "CDGRH5PQLVCRQDCVU5SMRJ7DTTF7H4COJ56BZ7GYWRT5I7RXF6JFNR46";
    const id = "0123456789abcdef".repeat(2);
    const asked = async (path: string) =>
      /^<(.+)>; rel=preload; as=fetch; crossorigin$/.exec(
        (await app.request(path)).headers.get("Link") ?? "",
      )?.[1];
    expect(await asked(`/v/${vault}`)).toBe(`/api/vaults/${vault}`);
    expect(await asked(`/v/${vault}/q/3`)).toBe(`/api/vaults/${vault}`);
    expect(await asked(`/join/${id}`)).toBe(`/api/setups/${id}`);
    expect(await asked(`/thief/${id}`)).toBe(`/api/thief/${id}`);
    for (const path of [
      "/",
      "/how-it-works",
      "/thief",
      "/vaults",
      "/v/CABC",
      `/v/${vault}x`,
      `/join/${id}/x`,
    ]) {
      expect([path, (await app.request(path)).headers.get("Link")]).toEqual([path, null]);
    }
  });

  it("sends the small copy of a file to browsers that can read it", async () => {
    const files = ["app.html", "assets/index-abc123.js"];
    for (const file of files) {
      writeFileSync(join(folder, "dist", `${file}.br`), "br");
      writeFileSync(join(folder, "dist", `${file}.gz`), "gz");
    }
    for (const path of ["/vaults", "/assets/index-abc123.js"]) {
      const ask = async (accepted: string) => {
        const { headers } = await app.request(path, { headers: { "Accept-Encoding": accepted } });
        return [headers.get("Content-Encoding"), headers.get("Vary")];
      };
      expect(await ask("gzip, deflate, br, zstd")).toEqual(["br", "Accept-Encoding"]);
      expect(await ask("gzip")).toEqual(["gzip", "Accept-Encoding"]);
      expect((await ask("identity"))[0]).toBeNull();
    }
    const script = await app.request("/assets/index-abc123.js", {
      headers: { "Accept-Encoding": "br" },
    });
    expect(script.headers.get("Content-Type")).toContain("javascript");
    expect(script.headers.get("Cache-Control")).toContain("immutable");
  });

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

  it("lets a page reach phone wallets only if this server has a project ID", async () => {
    const phones = { projectId: "0123456789abcdef0123456789abcdef", relay: "wss://relay.test" };
    const policyOf = async (app: Hono) =>
      (await app.request("/")).headers.get("Content-Security-Policy")!;
    const phonesOf = async (app: Hono) =>
      ((await (await app.request("/api/settings")).json()) as SettingsView).phones;

    const without = createApp(backend, () => "someone", { web: serveWeb(web) });
    expect(await phonesOf(without)).toBeNull();
    expect(await policyOf(without)).toContain("frame-src 'none'");

    const having = createApp(backend, () => "someone", { web: serveWeb(web), phones });
    expect(await phonesOf(having)).toEqual(phones);
    expect(await policyOf(having)).toMatch(/connect-src [^;]* wss:\/\/relay\.test /);
    expect(await policyOf(having)).toContain("frame-src https://verify.walletconnect.org");
  });

  it("does without the app if it isn't built", () => {
    expect(serveWeb(join(folder, "nowhere"))).toBeNull();
  });
});

describe("Vercel, which serves the app when it is hosted there", () => {
  interface Rules {
    buildCommand: string;
    rewrites: { source: string; destination: string }[];
    headers: { source: string; headers: { key: string; value: string }[] }[];
  }
  const rules = JSON.parse(
    readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8"),
  ) as Rules;
  const backendAt = /VITE_API_URL=(https:\/\/\S+)/.exec(rules.buildCommand)![1]!;

  it("allows a page exactly what this server allows it, and to reach the backend", async () => {
    const phones = { projectId: "", relay: "wss://relay.walletconnect.org" };
    const own = await createApp(backend, () => "someone", { web: serveWeb(web), phones }).request(
      "/nothing.txt",
    );
    const expected = new Headers(own.headers);
    expected.delete("Content-Type");
    expected.set(
      "Content-Security-Policy",
      expected
        .get("Content-Security-Policy")!
        .replace("connect-src 'self'", `connect-src 'self' ${backendAt}`),
    );
    const everywhere = rules.headers.find(({ source }) => source === "/(.*)")!;
    const theirs = new Headers(everywhere.headers.map(({ key, value }) => [key, value]));
    expect([...theirs]).toEqual([...expected]);
  });

  it.each(["/how-it-works", "/thief", "/thief/0123", "/vaults", "/v/CABC/q/3", "/thieves"])(
    "shows the same page for %s",
    async (path) => {
      const rule = rules.rewrites.find(({ source }) => new RegExp(`^${source}$`).test(path));
      const own = await app.request(path);
      expect(`<title>${rule?.destination.slice(1, -".html".length)}</title>`).toBe(
        await own.text(),
      );
    },
  );

  it("asks the same backend ahead", () => {
    const ahead = rules.headers.flatMap(({ headers }) =>
      headers.filter(({ key }) => key === "Link").map(({ value }) => value),
    );
    expect(ahead).toHaveLength(3);
    for (const link of ahead) expect(link).toContain(`<${backendAt}/api/`);
  });
});
