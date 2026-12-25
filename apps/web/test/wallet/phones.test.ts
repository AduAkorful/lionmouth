import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { openPage } from "./browser.ts";
import { type Habits, REFUSED, startPhone, varialApp } from "./phone.ts";
import { startRelay } from "./relay.ts";
import { sign, unsigned } from "./transaction.ts";

const PROJECT = "0123456789abcdef0123456789abcdef";
const SENTENCE = "I approve payment 17 from Studio money.";
const ama = Keypair.random();
const kofi = Keypair.random();

let relay: Awaited<ReturnType<typeof startRelay>>;
let phones: { stop: () => Promise<void> }[] = [];
let opened: string[] = [];

beforeAll(async () => {
  // Otherwise every page here would share one connection, and so would the phones.
  vi.stubEnv("DISABLE_GLOBAL_CORE", "true");
  relay = await startRelay();
});
afterEach(async () => {
  await Promise.all(phones.map((phone) => phone.stop()));
  phones = [];
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await relay.stop();
  vi.unstubAllEnvs();
});

/** A page of ours, on a server that has a project ID or doesn't. */
async function visit(before = {}, { configured = true } = {}) {
  opened = [];
  const page = await openPage(before, {
    location: { origin: "https://lionmouth.test" },
    open: (link: string) => void opened.push(link),
  });
  const settings = { phones: configured ? { projectId: PROJECT, relay: relay.url } : null };
  vi.stubGlobal("fetch", async (url: string) => {
    if (url !== "/api/settings") throw new Error(`Nobody should ask for ${url}`);
    return Response.json(settings);
  });
  return page;
}

type Page = Awaited<ReturnType<typeof visit>>;

/** Someone scans the code with this phone. */
async function pair(page: Page, habits: Partial<Habits> = {}, { here = false, key = ama } = {}) {
  const phone = await startPhone(relay.url, key, { ...varialApp(key), ...habits });
  phones.push(phone);
  const { signal } = new AbortController();
  const connecting = page.connectPhone((link) => void phone.open(link), {
    here,
    app: null,
    signal,
  });
  return { phone, connecting };
}

describe("a wallet on a phone", () => {
  it("connects by a code, and signs text and transactions", async () => {
    const page = await visit();
    expect(await page.canUsePhones()).toBe(true);
    const { phone, connecting } = await pair(page);
    const wallet = await connecting;

    // We don't know how the wallet on a phone signs, whatever it calls itself.
    expect(wallet).toMatchObject({
      ...{ kind: "phone", label: "Varial", address: ama.publicKey(), isSteady: false },
    });
    expect(wallet.app).toBeUndefined();
    expect(page.current()).toBe(wallet);
    expect(phone.askedBy).toEqual(["Lionmouth"]);
    expect(relay.projects).toContain(PROJECT);

    const signature = await wallet.signMessage(SENTENCE);
    expect(ama.verifyMessage(SENTENCE, signature)).toBe(true);
    const transaction = unsigned(ama);
    expect(await wallet.signTransaction(transaction)).toBe(sign(transaction, ama));
    expect(phone.requests).toMatchObject([
      { method: "stellar_signMessage", params: { message: SENTENCE } },
      { method: "stellar_signXDR", params: { xdr: transaction } },
    ]);
    // It was connected from another device, so there is nothing to open on this one.
    expect(opened).toEqual([]);
  });

  it("never shows its words to the server in between", async () => {
    const page = await visit();
    const { connecting } = await pair(page);
    await (await connecting).signMessage(SENTENCE);
    const seen = relay.kept.map(({ message }) => Buffer.from(message, "base64").toString()).join();
    expect(relay.kept.length).toBeGreaterThan(3);
    expect(seen).not.toContain("Studio money");
  });

  it("is opened for each request if it is on the same phone as the page", async () => {
    const page = await visit();
    const { connecting } = await pair(page, {}, { here: true });
    const wallet = await connecting;
    expect(wallet.app).toMatch(/^freighterwallet:\/\/wc\?sessionTopic=[0-9a-f]{64}$/);
    await wallet.signMessage(SENTENCE);
    expect(opened).toEqual([wallet.app]);
  });

  it.each(["javascript://%0aalert(1)", "data://x", "https://wallet.test/", "nonsense"])(
    "never opens a link like %s that a wallet names",
    async (opensWith) => {
      const page = await visit();
      const { connecting } = await pair(page, { opensWith }, { here: true });
      const wallet = await connecting;
      expect(wallet.app).toBeUndefined();
      await wallet.signMessage(SENTENCE);
      expect(opened).toEqual([]);
    },
  );

  it("is still the wallet in use on the next visit", async () => {
    const first = await visit();
    const { address } = await (await pair(first)).connecting;
    const next = await visit(first);
    expect(next.current()).toMatchObject({ kind: "phone", label: "Varial", address });
    expect(next.phoneWallets()).toEqual([next.current()]);
  });

  it("can be switched back to while it is connected", async () => {
    const page = await visit();
    const mine = await (await pair(page)).connecting;
    const other = await (await pair(page, {}, { key: kofi })).connecting;
    expect(page.current()).toBe(other);
    expect(page.phoneWallets()).toEqual([other, mine]);
    page.backToPhone(ama.publicKey());
    expect(page.current()).toBe(mine);
  });
});

describe("a phone that doesn't do what we need", () => {
  it.each<[string, Partial<Habits>, string, RegExp]>([
    ["is on another network", { networks: ["pubnet"] }, "wrong-network", /test network/],
    ["can't sign text", { methods: ["stellar_signXDR"] }, "failed", /can't sign text/],
    ["says no", { accepts: false }, "declined", /declined on the phone/],
  ])("isn't connected if it %s", async (_, habits, code, words) => {
    const page = await visit();
    const { connecting } = await pair(page, habits);
    await expect(connecting).rejects.toMatchObject({ code, message: expect.stringMatching(words) });
    expect(page.current()).toBeNull();
    expect(page.phoneWallets()).toEqual([]);
  });

  it.each<[string, Habits["answer"], string]>([
    ["declines", () => Promise.reject(REFUSED), "declined"],
    ["signs with another account", varialApp(kofi).answer, "wrong-signature"],
    [
      "says that it used another account",
      () => ({ signature: "", signerAddress: kofi.publicKey() }),
      "wrong-account",
    ],
    ["answers with nothing", () => ({}), "wrong-signature"],
    ["fails", () => Promise.reject({ code: -32000, message: "Algo deu errado" }), "failed"],
  ])("gives no signature if it %s", async (_, answer, code) => {
    const page = await visit();
    const wallet = await (await pair(page, { answer })).connecting;
    await expect(wallet.signMessage(SENTENCE)).rejects.toMatchObject({ code });
  });

  it("explains that a long text needs a computer", async () => {
    const page = await visit();
    const answer = () => Promise.reject({ code: -32000, message: "Message too long (max 1KB)" });
    const wallet = await (await pair(page, { answer })).connecting;
    await expect(wallet.signMessage("é".repeat(513))).rejects.toThrow(/too long for Varial/);
    await expect(wallet.signMessage("é".repeat(512))).rejects.toThrow(/Check that it is on/);
  });
});

describe("ending it", () => {
  it("tells the phone when someone disconnects here", async () => {
    const page = await visit();
    const { phone, connecting } = await pair(page);
    await connecting;
    page.disconnect();
    expect(page.current()).toBeNull();
    expect(page.phoneWallets()).toEqual([]);
    await vi.waitFor(() => expect(phone.ended).toHaveLength(1), { timeout: 5_000 });
  });

  it("notices when someone disconnects on the phone", async () => {
    const page = await visit();
    const { phone, connecting } = await pair(page);
    await connecting;
    const changed = vi.fn();
    page.subscribe(changed);
    await phone.hangUp();
    await vi.waitFor(() => expect(changed).toHaveBeenCalled(), { timeout: 5_000 });
    expect(page.current()).toBeNull();
  });

  it("doesn't keep a phone that accepts after the window was closed", async () => {
    const page = await visit();
    const phone = await startPhone(relay.url, ama);
    phones.push(phone);
    const window = new AbortController();
    let link = "";
    const connecting = page.connectPhone(
      (shown) => {
        link = shown;
        window.abort();
      },
      { here: false, app: null, signal: window.signal },
    );
    await expect(connecting).rejects.toMatchObject({ code: "declined" });
    await phone.open(link);
    await vi.waitFor(() => expect(phone.ended).toHaveLength(1), { timeout: 5_000 });
    expect(page.current()).toBeNull();
  });
});

describe("without what it needs", () => {
  it("isn't offered if the server has no project ID", async () => {
    const page = await visit({}, { configured: false });
    expect(await page.canUsePhones()).toBe(false);
    const { connecting } = await pair(page);
    await expect(connecting).rejects.toThrow(/doesn't support phone wallets/);
  });

  it("isn't offered if the server can't be asked", async () => {
    const page = await visit();
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    expect(await page.canUsePhones()).toBe(false);
  });

  it.each(["nonsense", "{}", '[{"address":"x"}]', '[{"address":null}]'])(
    "forgets what it can't read: %s",
    async (kept) => {
      const page = await visit();
      page.local.setItem("lionmouth.phones", kept);
      expect(page.phoneWallets()).toEqual([]);
    },
  );
});
