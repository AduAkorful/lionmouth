/** Reminders on this device: whether they are on, and turning them on and off. */
import type { DeviceView } from "@lionmouth/shared";

import { api } from "../data/api.ts";
import { reminded } from "../data/keep.ts";

const WORKER = "/reminders.js";
/** In milliseconds. How long before the server is told again that this device is still here. */
const RENEW_AFTER = 86_400_000;

export type Reminding =
  | "on"
  | "off"
  /** Someone said no when the browser asked, and only they can take that back. */
  | "blocked"
  /** Apple's phones only show notifications of sites on the home screen. */
  | "home-screen"
  /** This browser doesn't do it at all, or not in a private window. */
  | "never";

export function remindingOf(wallet: string): Reminding {
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
    return isApplePhone() ? "home-screen" : "never";
  }
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && reminded.all().wallets.includes(wallet)
    ? "on"
    : "off";
}

/** An iPad says that it is a Mac, but no Mac has a screen to touch. */
const isApplePhone = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const listeners = new Set<() => void>();
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const changed = () => listeners.forEach((listener) => listener());

/** The browser asks first, but only the first time. */
export async function turnOn(wallet: string): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    changed();
    throw new Error(
      permission === "denied"
        ? "Notifications are blocked. You can allow them in your browser's settings for this site."
        : "Reminders need your permission. Try again, and choose Allow.",
    );
  }
  await tell([...new Set([...reminded.all().wallets, wallet])]);
}

export async function turnOff(wallet: string): Promise<void> {
  const wallets = reminded.all().wallets.filter((one) => one !== wallet);
  const subscription = await subscriptionOf(await navigator.serviceWorker.getRegistration());
  if (subscription) {
    const told = api.remind({ wallet, device: deviceOf(subscription), on: false });
    // For the last wallet the browser itself can end it, whether or not the server hears of it.
    if (wallets.length === 0) await Promise.all([told.catch(() => {}), subscription.unsubscribe()]);
    else await told;
  }
  reminded.keep({ ...reminded.all(), wallets });
  changed();
}

/**
 * Makes sure that this device still gets what it should. Browsers give themselves a new address now and
 * then, and a server can lose its list.
 */
export async function renew(): Promise<void> {
  const { wallets, endpoint, at } = reminded.all();
  if (wallets.length === 0) return;
  if (remindingOf(wallets[0]!) !== "on") {
    // Permission was taken back, and with it the address is gone. Who allows it again starts afresh.
    reminded.keep({ wallets: [], endpoint: null, at: 0 });
    return changed();
  }
  const subscription = await subscriptionOf(await navigator.serviceWorker.getRegistration());
  if (subscription?.endpoint === endpoint && Date.now() - at < RENEW_AFTER) return;
  await tell(wallets);
}

/** Lets the server write to this device about these wallets. */
async function tell(wallets: readonly string[]): Promise<void> {
  const device = deviceOf(await subscribed());
  await Promise.all(wallets.map((wallet) => api.remind({ wallet, device, on: true })));
  reminded.keep({ wallets: [...wallets], endpoint: device.endpoint, at: Date.now() });
  changed();
}

/** The address where our server can reach this browser, and nobody else can. */
async function subscribed(): Promise<PushSubscription> {
  const { reminderKey } = await api.settings();
  await navigator.serviceWorker.register(WORKER);
  const registration = await navigator.serviceWorker.ready;
  const before = await subscriptionOf(registration);
  if (before && keyOf(before) === reminderKey) return before;
  // It belongs to a server that is no more, and there can only be one at a time.
  await before?.unsubscribe();
  const options = { userVisibleOnly: true, applicationServerKey: reminderKey };
  return registration.pushManager.subscribe(options).catch(() => {
    throw new Error("This browser can't get notifications right now. Please try again later.");
  });
}

const subscriptionOf = async (registration: ServiceWorkerRegistration | undefined) =>
  (await registration?.pushManager.getSubscription()) ?? null;

function deviceOf(subscription: PushSubscription): DeviceView {
  const { endpoint, keys } = subscription.toJSON() as Required<PushSubscriptionJSON>;
  return { endpoint, p256dh: keys["p256dh"]!, auth: keys["auth"]! };
}

/** In base64url, as the server writes it. */
function keyOf({ options: { applicationServerKey } }: PushSubscription): string {
  const bytes = String.fromCharCode(...new Uint8Array(applicationServerKey ?? new ArrayBuffer(0)));
  return btoa(bytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
