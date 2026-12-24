import type { DeviceView } from "@lionmouth/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ReminderStore } from "../src/reminders/reminder-store.ts";
import { startBackend, work } from "./backend.ts";
import { FakeServices } from "./services.ts";
import {
  DAY,
  EVERYONE,
  FakeStellar,
  keys,
  type Name,
  OPENS_AT,
  pay,
  VAULT,
  WAIT,
} from "./stellar.ts";

const HOUR = 3_600;
const MINUTE = 60;
/** When most requests here open. The first three are the ones in `meet`. */
const LATER = OPENS_AT;

let stellar: FakeStellar;
let services: FakeServices;
let backend: ReturnType<typeof startBackend>;

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar();
  services = new FakeServices();
  backend = startBackend(stellar, ":memory:", services);
  await meet();
});

/** Everyone has taken part in the vault, long ago: each of them asked for something once. */
async function meet() {
  stellar.now_ = LATER - 10 * DAY;
  for (const name of EVERYONE) {
    const signed = await stellar.wallets.ask(VAULT, keys[name], "Hello", stellar.now_ + 60);
    await stellar.forward(VAULT, [], signed);
  }
  await backend.vaults.view(VAULT);
  await backend.watcher.tick();
  stellar.now_ = LATER - DAY;
  await backend.watcher.tick();
}

/** What the server does by itself, all the time. */
async function pass(seconds = 0) {
  stellar.now_ += seconds;
  await backend.watcher.tick();
  await backend.reminders.tick();
}

const turn = (on: boolean, name: Name, device: DeviceView) =>
  backend.reminders.set({ wallet: keys[name].publicKey(), device, on });

async function browserOf(name: Name, at?: string): Promise<DeviceView> {
  const device = services.browser(at);
  await turn(true, name, device);
  return device;
}

describe("the first moment: someone asks", () => {
  it("tells the others, and not who asked", async () => {
    const [ama, kofi, esi] = [
      await browserOf("Ama"),
      await browserOf("Kofi"),
      await browserOf("Esi"),
    ];
    const id = stellar.ask(LATER);
    await pass();
    expect(services.received.map(({ endpoint }) => endpoint).sort()).toEqual(
      [kofi.endpoint, esi.endpoint].sort(),
    );
    expect(services.received.map(({ endpoint }) => endpoint)).not.toContain(ama.endpoint);
    // The whole message: nothing about payments, or about anyone's answer.
    expect(services.received[0]!.message).toEqual({
      moment: "asked",
      vault: VAULT,
      name: "Studio money",
      question: id,
      label: "Invoice 1042",
      at: LATER - 30,
    });
    expect(services.received[0]!.headers.get("TTL")).toBe(String(LATER - 30 - stellar.now_));
    expect(services.received[0]!.headers.get("Urgency")).toBe("normal");
  });

  it("says it once, also after a restart and after the copy was thrown away", async () => {
    await browserOf("Kofi");
    stellar.ask(LATER);
    await pass();
    await pass(10);
    expect(services.said()).toEqual(["asked 4"]);
    backend.database.exec("DELETE FROM changes; DELETE FROM questions; DELETE FROM used;");
    backend.database.exec("DELETE FROM vaults");
    await backend.vaults.view(VAULT);
    await pass(10);
    expect(services.said()).toEqual([]);
  });

  it("leaves out what was already going on when reminders were turned on", async () => {
    stellar.ask(LATER);
    // Nobody has looked at the vault since, so the copy doesn't have it yet.
    stellar.now_ += 100;
    await browserOf("Kofi");
    await pass();
    expect(services.said()).toEqual([]);
    stellar.ask(LATER);
    await pass();
    expect(services.said()).toEqual(["asked 5"]);
  });

  it("leaves out whoever has answered by then, and what opens within a minute", async () => {
    await browserOf("Kofi");
    await stellar.sealAll(stellar.ask(LATER), ["Kofi"]);
    stellar.ask(stellar.now_ + 89);
    await pass();
    expect(services.said()).toEqual([]);
    stellar.ask(stellar.now_ + 90);
    await pass();
    expect(services.said()).toEqual(["asked 6"]);
  });

  it("still tells about a vault that nobody has looked at for weeks", async () => {
    await browserOf("Kofi");
    await pass(60 * DAY);
    stellar.ask(stellar.now_ + DAY);
    await pass();
    expect(services.said()).toEqual(["asked 4"]);
  });

  it("tells only present signers who took part", async () => {
    const esi = await browserOf("Esi");
    // Yaw used the vault once, but the others took that place back.
    await browserOf("Yaw");
    const { database } = backend;
    const use = database.prepare("INSERT INTO used (wallet, vault) VALUES (?, ?)");
    use.run(keys.Yaw.publicKey(), VAULT);
    // Kofi's wallet is in the vault, but as far as we know Kofi never did anything there.
    await browserOf("Kofi");
    database.prepare("DELETE FROM used WHERE wallet = ?").run(keys.Kofi.publicKey());
    stellar.ask(LATER);
    await pass();
    expect(services.received.map(({ endpoint }) => endpoint)).toEqual([esi.endpoint]);
  });
});

describe("the second moment: an hour is left", () => {
  it("tells whoever hasn't answered, and only once", async () => {
    await browserOf("Ama");
    await browserOf("Kofi");
    await browserOf("Esi");
    const id = stellar.ask(LATER);
    await stellar.sealAll(id, ["Kofi"]);
    await pass();
    expect(services.said()).toEqual([`asked ${id}`]);
    stellar.now_ = LATER - HOUR - 1;
    await pass();
    expect(services.said()).toEqual([]);
    await pass(1);
    // Ama asked for it, but hasn't answered either.
    expect(services.received[0]!.message.at).toBe(LATER);
    expect(services.said()).toEqual([`soon ${id}`, `soon ${id}`]);
    await pass(MINUTE);
    expect(services.said()).toEqual([]);
  });

  it("doesn't come right after the first one", async () => {
    await browserOf("Ama");
    await browserOf("Kofi");
    const id = stellar.ask(stellar.now_ + 45 * MINUTE);
    await pass();
    expect(services.said()).toEqual([`asked ${id}`]);
    await pass(30 * MINUTE - 1);
    expect(services.said()).toEqual([]);
    await pass(1);
    expect(services.said()).toEqual([`soon ${id}`, `soon ${id}`]);
  });

  it("isn't sent when it is too late to answer", async () => {
    await browserOf("Kofi");
    stellar.ask(LATER);
    await pass();
    expect(services.said()).toEqual(["asked 4"]);
    stellar.now_ = LATER - 89;
    await pass();
    expect(services.said()).toEqual([]);
  });
});

describe("the third moment: it can still be stopped", () => {
  /** Esi differs, so it waits. */
  async function wait() {
    const id = stellar.ask(LATER);
    await stellar.sealAll(id, ["Ama", "Kofi"]);
    await stellar.sealAll(id, ["Esi"], pay({ amount: 1n }));
    await pass();
    services.said();
    stellar.now_ = LATER + 1;
    await work(backend.opener);
    return id;
  }

  it("tells every signer at once, whatever they answered", async () => {
    const devices = [await browserOf("Ama"), await browserOf("Kofi"), await browserOf("Esi")];
    const id = await wait();
    await pass();
    expect(services.received.map(({ endpoint }) => endpoint).sort()).toEqual(
      devices.map(({ endpoint }) => endpoint).sort(),
    );
    const { message, headers } = services.received[0]!;
    expect(message).toEqual({
      moment: "waiting",
      vault: VAULT,
      name: "Studio money",
      question: id,
      label: "Invoice 1042",
      at: stellar.now_ + WAIT,
    });
    expect(headers.get("Urgency")).toBe("high");
    expect(headers.get("TTL")).toBe(String(WAIT));
    services.said();
    await pass(10);
    expect(services.said()).toEqual([]);
  });

  it("goes before all others when there is much to send", async () => {
    await browserOf("Kofi");
    const waiting = await wait();
    // One of these is over sooner than the wait, and one later.
    const [late, soon] = [stellar.ask(stellar.now_ + 2 * WAIT), stellar.ask(stellar.now_ + 100)];
    await backend.watcher.tick();
    const store = new ReminderStore(backend.database);
    const due = (limit: number) => store.due(stellar.now_, limit).map(({ question }) => question);
    expect(due(3)).toEqual([waiting, soon, late]);
    expect(due(1)).toEqual([waiting]);
  });

  it("isn't sent when it is too late to stop it", async () => {
    await browserOf("Kofi");
    await wait();
    await backend.watcher.tick();
    stellar.now_ += WAIT - 14;
    await backend.reminders.tick();
    expect(services.said()).toEqual([]);
    stellar.now_ -= 1;
    await backend.reminders.tick();
    expect(services.said()).toEqual(["waiting 4"]);
  });

  it("says nothing about what was stopped by then", async () => {
    await browserOf("Kofi");
    stellar.stop(await wait(), "Esi");
    await pass();
    expect(services.said()).toEqual([]);
  });

  it("says nothing about what was done at once", async () => {
    await browserOf("Kofi");
    await stellar.sealAll(stellar.ask(LATER), EVERYONE);
    stellar.now_ = LATER + 1;
    await backend.watcher.tick();
    await work(backend.opener);
    await pass();
    expect(backend.vaults.saved(VAULT).questions[0]!.status).toBe("done");
    expect(services.said()).toEqual([]);
  });

  it("takes the place of an older reminder that hasn't arrived, on that device only", async () => {
    await browserOf("Ama");
    await browserOf("Kofi");
    const id = stellar.ask(LATER);
    await pass();
    stellar.now_ = LATER - HOUR;
    await pass();
    const topics = services.received
      .filter(({ message }) => message.question === id)
      .map(({ endpoint, headers }) => [endpoint, headers.get("Topic")!] as const);
    expect(topics.length).toBe(3);
    expect(new Set(topics.map(([endpoint]) => endpoint)).size).toBe(2);
    expect(new Set(topics.map(([, topic]) => topic)).size).toBe(2);
    expect(topics.every(([, topic]) => /^[\w-]{32}$/.test(topic))).toBe(true);
  });
});

describe("devices", () => {
  it("are told once, however many wallets are on them", async () => {
    const shared = services.browser();
    await turn(true, "Kofi", shared);
    await turn(true, "Esi", shared);
    stellar.ask(LATER);
    await pass();
    expect(services.said()).toEqual(["asked 4"]);
    await turn(false, "Kofi", shared);
    stellar.ask(LATER);
    await pass();
    expect(services.said()).toEqual(["asked 5"]);
    await turn(false, "Esi", shared);
    stellar.ask(LATER);
    await pass();
    expect(services.said()).toEqual([]);
  });

  it("are forgotten when their service says they are gone", async () => {
    const gone = await browserOf("Kofi");
    await turn(true, "Esi", gone);
    services.answers.set(gone.endpoint, 410);
    stellar.ask(LATER);
    await pass();
    expect(services.asked).toBe(1);
    stellar.ask(LATER);
    await pass(DAY / 2);
    expect(services.asked).toBe(1);
    expect(backend.database.prepare("SELECT count(*) AS n FROM devices").get()!["n"]).toBe(0);
    expect(backend.database.prepare("SELECT count(*) AS n FROM reminded").get()!["n"]).toBe(0);
  });

  it("get what failed again after a pause, and hold up nobody else", async () => {
    const kofi = await browserOf("Kofi");
    await browserOf("Esi");
    services.answers.set(kofi.endpoint, new Error("down"));
    stellar.ask(LATER);
    await pass();
    expect(services.said()).toEqual(["asked 4"]);
    await pass(29);
    expect(services.asked).toBe(2);
    await pass(1);
    expect(services.asked).toBe(3);
    await pass(59);
    expect(services.asked).toBe(3);
    services.answers.delete(kofi.endpoint);
    await pass(1);
    expect(services.said()).toEqual(["asked 4"]);
    await pass(DAY / 2);
    expect(services.said()).toEqual([]);
  });

  it("are given up in the end, if nothing ever arrives", async () => {
    const kofi = await browserOf("Kofi");
    services.answers.set(kofi.endpoint, 403);
    stellar.ask(LATER);
    for (let i = 0; i < 100; i += 1) await pass(600);
    expect(services.asked).toBe(50);
  });

  it("are at most ten for a wallet, and the one that was away longest goes first", async () => {
    const devices: DeviceView[] = [];
    for (let i = 0; i < 11; i += 1) {
      stellar.now_ += 1;
      devices.push(await browserOf("Kofi"));
      if (i > 0) await turn(true, "Kofi", devices[0]!);
    }
    stellar.ask(LATER);
    await pass();
    const told = services.received.map(({ endpoint }) => endpoint);
    expect(told.length).toBe(10);
    expect(told).toContain(devices[0]!.endpoint);
    expect(told).not.toContain(devices[1]!.endpoint);
  });
});

describe("the route", () => {
  const put = (body: unknown) =>
    backend.app.request("/api/reminders", { method: "PUT", body: JSON.stringify(body) });

  it("turns them on and off", async () => {
    const [wallet, device] = [keys.Kofi.publicKey(), services.browser()];
    expect((await put({ wallet, device, on: true })).status).toBe(204);
    stellar.ask(LATER);
    await pass();
    expect(services.said()).toEqual(["asked 4"]);
    expect((await put({ wallet, device, on: false })).status).toBe(204);
    stellar.ask(LATER);
    await pass();
    expect(services.said()).toEqual([]);
  });

  it("refuses an address that isn't at a known service", async () => {
    const device = { ...services.browser(), endpoint: "https://example.com/abc" };
    const reply = await put({ wallet: keys.Kofi.publicKey(), device, on: true });
    expect(reply.status).toBe(409);
    expect(await reply.json()).toMatchObject({ error: { code: "NoReminders" } });
  });

  it.each([
    ["a key that isn't on the curve", { p256dh: Buffer.alloc(65, 4).toString("base64url") }],
    ["a short key", { p256dh: "BCVx" }],
    ["a short secret", { auth: "BTBZ" }],
    ["an address that is none", { endpoint: "nonsense" }],
    ["a very long address", { endpoint: `https://fcm.googleapis.com/${"a".repeat(1_024)}` }],
  ])("refuses %s", async (_, wrong) => {
    const device = { ...services.browser(), ...wrong };
    const reply = await put({ wallet: keys.Kofi.publicKey(), device, on: true });
    expect(reply.status).toBe(400);
  });

  it("tells the app which key to give the browser, and it stays the same", async () => {
    const { reminderKey } = (await (await backend.app.request("/api/settings")).json()) as {
      reminderKey: string;
    };
    expect(Buffer.from(reminderKey, "base64url").length).toBe(65);
    expect(reminderKey).toBe(backend.reminders.key);
  });
});
