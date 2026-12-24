import type { ReminderView } from "@lionmouth/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { calendarFile, calendarName } from "../src/reminders/calendar.ts";
import { wordsOf } from "../src/reminders/words.ts";
import { storage } from "./wallet/browser.ts";

const VAULT = `C${"A".repeat(55)}`;
const HOUR = 3_600;
/** Noon where this runs, so that a few hours more or less are still the same day. */
const NOON = new Date(2027, 0, 15, 12).getTime() / 1000;
const TOMORROW = NOON + 24 * HOUR;

const reminder = (change: Partial<ReminderView> = {}): ReminderView => ({
  moment: "asked",
  vault: VAULT,
  name: "Studio money",
  question: 7,
  label: "Invoice 1042",
  at: NOON + 2 * HOUR,
  ...change,
});

/** A time as this computer writes it, on one line. */
const clock = (at: number) =>
  new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
    .format(at * 1000)
    .replace(/\s/g, "\u00a0");

describe("what a reminder says", () => {
  const body = (change: Partial<ReminderView>) => wordsOf(reminder(change), NOON).body;

  it("names the multisig, the request and the time", () => {
    expect(wordsOf(reminder(), NOON)).toEqual({
      title: "Studio money",
      body: `Invoice 1042. Answer before ${clock(NOON + 2 * HOUR)}.`,
    });
    expect(body({ label: "What do we pay Acme?" })).toMatch(/^What do we pay Acme\? Answer before/);
    expect(body({ at: TOMORROW })).toBe(
      `Invoice 1042. Answer before tomorrow at ${clock(TOMORROW)}.`,
    );
  });

  it.each([
    [HOUR - 3, "an hour"],
    [HOUR, "an hour"],
    [30 * 60 - 4, "30 minutes"],
    [95, "2 minutes"],
    [10, "a minute"],
    // A device whose clock is ahead.
    [-20, "a minute"],
  ])("rounds what is left, %i seconds", (left, words) => {
    expect(body({ moment: "soon", at: NOON + left })).toBe(
      `Invoice 1042 opens in ${words}. Your answer is missing.`,
    );
  });

  it("says how long something can be stopped", () => {
    expect(body({ moment: "waiting", at: TOMORROW })).toBe(
      `Invoice 1042 is waiting. You can stop it until tomorrow at ${clock(TOMORROW)}.`,
    );
  });
});

describe("the script that shows it", () => {
  const PATH = `/v/${VAULT}/q/7`;
  const page = (path: string) => ({ url: `https://app.example${path}`, focus: vi.fn() });
  let listeners: Map<string, (event: unknown) => void>;
  let pages: ReturnType<typeof page>[];
  const showNotification = vi.fn();
  const openWindow = vi.fn();

  beforeEach(async () => {
    vi.resetModules();
    vi.resetAllMocks();
    listeners = new Map();
    pages = [];
    vi.stubGlobal("self", {
      addEventListener: (name: string, listener: (event: unknown) => void) =>
        listeners.set(name, listener),
      registration: { showNotification },
      clients: { matchAll: async () => pages, openWindow },
    });
    // By its name only, because TypeScript checks it with what a page doesn't have.
    await import(new URL("../worker/reminders.ts", import.meta.url).pathname);
  });
  afterEach(() => vi.unstubAllGlobals());

  /** Gives it an event, and waits for what it asks the browser to wait for. */
  async function fire(name: string, event: object) {
    let done: unknown;
    listeners.get(name)!({ ...event, waitUntil: (work: unknown) => (done = work) });
    await done;
  }
  const click = async () => {
    const close = vi.fn();
    await fire("notificationclick", { notification: { data: { path: PATH }, close } });
    expect(close).toHaveBeenCalled();
  };

  it("shows one notification for each request", async () => {
    await fire("push", { data: { json: () => reminder() } });
    expect(showNotification).toHaveBeenCalledWith(
      "Studio money",
      expect.objectContaining({
        body: expect.stringContaining("Invoice 1042") as string,
        tag: PATH,
        renotify: true,
        data: { path: PATH },
      }),
    );
  });

  it("opens the request, and leaves other pages of ours as they are", async () => {
    pages = [page("/vaults"), page(`${PATH}1`)];
    await click();
    expect(openWindow).toHaveBeenCalledWith(PATH);
    for (const { focus } of pages) expect(focus).not.toHaveBeenCalled();
  });

  it("goes to a page that shows the request already", async () => {
    pages = [page("/vaults"), page(PATH)];
    await click();
    expect(pages[1]!.focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });
});

describe("turning them on and off", () => {
  const KEY = "BAAB_-8";
  const [AMA, KOFI] = ["GAMA", "GKOFI"];

  /** A browser that can be asked for permission, and has one address at a time. */
  function aBrowser({ says = "granted" }: { says?: NotificationPermission } = {}) {
    let count = 0;
    let subscription: PushSubscription | null = null;
    const subscribe = vi.fn(async ({ applicationServerKey }: { applicationServerKey: string }) => {
      const endpoint = `https://push.example/${(count += 1)}`;
      const bytes = Buffer.from(applicationServerKey, "base64url");
      subscription = {
        endpoint,
        options: { applicationServerKey: new Uint8Array(bytes).buffer },
        toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
        unsubscribe: vi.fn(async () => {
          subscription = null;
          return true;
        }),
      } as unknown as PushSubscription;
      return subscription;
    });
    const registration = { pushManager: { subscribe, getSubscription: async () => subscription } };
    let registered = false;
    const serviceWorker = {
      register: vi.fn(async () => void (registered = true)),
      getRegistration: async () => (registered ? registration : undefined),
      ready: Promise.resolve(registration),
    };
    const Notification = {
      permission: "default" as NotificationPermission,
      requestPermission: vi.fn(async () => (Notification.permission = says)),
    };
    vi.stubGlobal("Notification", Notification);
    vi.stubGlobal("window", { PushManager: {}, Notification });
    vi.stubGlobal("navigator", { serviceWorker, userAgent: "Chrome", maxTouchPoints: 0 });
    return { Notification, subscribe, serviceWorker, lose: () => (subscription = null) };
  }

  let asked: { wallet: string; device: { endpoint: string }; on: boolean }[];
  let serverKey: string;
  let down: boolean;
  const open = () => import("../src/reminders/device.ts");

  beforeEach(() => {
    vi.resetModules();
    asked = [];
    serverKey = KEY;
    down = false;
    vi.stubGlobal("localStorage", storage());
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (down) throw new TypeError("Failed to fetch");
      if (url === "/api/settings") return Response.json({ phones: null, reminderKey: serverKey });
      asked.push(JSON.parse(String(init.body)) as (typeof asked)[number]);
      return new Response(null, { status: 204 });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const told = () =>
    asked.splice(0).map(({ wallet, device, on }) => `${wallet} ${device.endpoint.at(-1)} ${on}`);

  it("tells the server where this browser is, for this wallet only", async () => {
    aBrowser();
    const { remindingOf, turnOn } = await open();
    expect(remindingOf(AMA)).toBe("off");
    await turnOn(AMA);
    expect([remindingOf(AMA), remindingOf(KOFI)]).toEqual(["on", "off"]);
    expect(told()).toEqual(["GAMA 1 true"]);
  });

  it("asks for permission once, and uses one address for all wallets", async () => {
    const { subscribe } = aBrowser();
    const { remindingOf, turnOn, turnOff } = await open();
    await turnOn(AMA);
    await turnOn(KOFI);
    expect(subscribe).toHaveBeenCalledTimes(1);
    told();
    await turnOff(AMA);
    expect(told()).toEqual(["GAMA 1 false"]);
    expect([remindingOf(AMA), remindingOf(KOFI)]).toEqual(["off", "on"]);
  });

  it("changes nothing if someone says no, and says how to take that back", async () => {
    aBrowser({ says: "denied" });
    const { remindingOf, turnOn } = await open();
    await expect(turnOn(AMA)).rejects.toThrow("Notifications are blocked");
    expect(remindingOf(AMA)).toBe("blocked");
    expect(told()).toEqual([]);
  });

  it("stays off if the server can't be reached", async () => {
    aBrowser();
    down = true;
    const { remindingOf, turnOn } = await open();
    await expect(turnOn(AMA)).rejects.toThrow("server can't be reached");
    expect(remindingOf(AMA)).toBe("off");
  });

  it("can always be turned off for the last wallet, because the browser itself ends it", async () => {
    aBrowser();
    const { remindingOf, turnOn, turnOff } = await open();
    await turnOn(AMA);
    down = true;
    await turnOff(AMA);
    expect(remindingOf(AMA)).toBe("off");
    const registration = await navigator.serviceWorker.getRegistration();
    expect(await registration!.pushManager.getSubscription()).toBeNull();
  });

  it("stays on for a wallet if the server hasn't heard that it should stop", async () => {
    aBrowser();
    const { remindingOf, turnOn, turnOff } = await open();
    await turnOn(AMA);
    await turnOn(KOFI);
    down = true;
    await expect(turnOff(AMA)).rejects.toThrow("server can't be reached");
    expect(remindingOf(AMA)).toBe("on");
  });

  describe("when the app is opened again", () => {
    it("says nothing to the server on the same day, and tells it again on the next", async () => {
      vi.useFakeTimers({ now: NOON * 1000, toFake: ["Date"] });
      aBrowser();
      const { renew, turnOn } = await open();
      await renew();
      expect(told()).toEqual([]);
      await turnOn(AMA);
      told();
      await renew();
      expect(told()).toEqual([]);
      vi.setSystemTime(TOMORROW * 1000);
      await renew();
      expect(told()).toEqual(["GAMA 1 true"]);
    });

    it("gets a new address at once if the browser lost the old one", async () => {
      const { lose } = aBrowser();
      const { renew, turnOn } = await open();
      await turnOn(AMA);
      told();
      lose();
      await renew();
      expect(told()).toEqual(["GAMA 2 true"]);
    });

    it("gets a new address for a server with another key", async () => {
      vi.useFakeTimers({ now: NOON * 1000, toFake: ["Date"] });
      aBrowser();
      const { renew, turnOn } = await open();
      await turnOn(AMA);
      told();
      serverKey = "BBBB_-8";
      vi.setSystemTime(TOMORROW * 1000);
      await renew();
      expect(told()).toEqual(["GAMA 2 true"]);
    });

    it("forgets it all if permission was taken back, and never asks by itself", async () => {
      const { Notification } = aBrowser();
      const { remindingOf, renew, turnOn } = await open();
      await turnOn(AMA);
      told();
      Notification.permission = "default";
      await renew();
      Notification.permission = "granted";
      expect(remindingOf(AMA)).toBe("off");
      expect(Notification.requestPermission).toHaveBeenCalledTimes(1);
      expect(told()).toEqual([]);
    });
  });

  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)", 5, "home-screen"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5, "home-screen"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0, "never"],
    ["Mozilla/5.0 (X11; Linux x86_64)", 0, "never"],
  ])("knows what helps in a browser that can't, %s with %i", async (userAgent, touch, says) => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent, maxTouchPoints: touch });
    expect((await open()).remindingOf(AMA)).toBe(says);
  });
});

describe("the calendar entry", () => {
  const LINK = `https://app.example/v/${VAULT}/q/7`;
  const file = (label = "Invoice 1042", { answered = false, left = 5 * HOUR } = {}) =>
    calendarFile(
      {
        question: { id: 7, label, opensAt: 1_800_000_000 },
        vault: { id: VAULT, name: "Studio money" },
        link: LINK,
        answered,
      },
      1_800_000_000 - left,
    );
  /** As a calendar reads it, with the cut lines put together again. */
  const read = (text: string) =>
    Object.fromEntries(
      text
        .replaceAll("\r\n ", "")
        .split("\r\n")
        .map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1)]),
    ) as Record<string, string>;

  it("is at the opening time, in world time", () => {
    expect(read(file())).toMatchObject({
      DTSTART: "20270115T080000Z",
      DTEND: "20270115T081000Z",
      SUMMARY: "Invoice 1042 opens\\, Studio money",
      URL: LINK,
      UID: `${VAULT}-7@lionmouth`,
    });
  });

  it("rings early for whoever has to answer, but not in the past", () => {
    expect(read(file())["TRIGGER"]).toBe("-PT1H");
    expect(read(file("a", { left: 2 * HOUR }))["TRIGGER"]).toBe("-PT10M");
    expect(read(file("a", { answered: true }))["TRIGGER"]).toBe("PT0M");
  });

  it("keeps every line short and every letter whole, and lets no label add lines", () => {
    const label = "Räume für Künstler; \\ 会议室的租金 🦁🦁🦁🦁🦁🦁\nBEGIN:VALARM";
    const text = file(label);
    for (const line of text.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(text).not.toContain("\ufffd");
    expect(read(text)["SUMMARY"]).toBe(
      "Räume für Künstler\\; \\\\ 会议室的租金 🦁🦁🦁🦁🦁🦁\\nBEGIN:VALARM opens\\, Studio money",
    );
    expect(text.match(/^BEGIN:VALARM/gm)).toHaveLength(1);
  });

  it.each([
    ["Invoice 1042", "Invoice-1042.ics"],
    ["What do we pay Acme?", "What-do-we-pay-Acme.ics"],
    ["../../etc", "etc.ics"],
    ["会议室", "会议室.ics"],
    ["???", "request.ics"],
  ])("calls the file for %s %s", (label, name) => expect(calendarName(label)).toBe(name));
});
