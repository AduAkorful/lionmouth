/**
 * Shows reminders while no page of ours is open. The browser starts it for each message, and stops it
 * again. It keeps nothing, and leaves every request of the app alone.
 *
 * `build/worker.ts` makes one file of it, because not every browser takes one that imports others.
 */
import type { ReminderView } from "@lionmouth/shared";

import { wordsOf } from "../src/reminders/words.ts";

const worker = self as unknown as ServiceWorkerGlobalScope;

/** What `showNotification` takes as well, but TypeScript doesn't know. */
interface Shown extends NotificationOptions {
  /** Makes a sound again, although it takes the place of an older one. */
  renotify: boolean;
  data: { path: string };
}

worker.addEventListener("push", (event) => {
  const reminder = event.data!.json() as ReminderView;
  const { title, body } = wordsOf(reminder, Math.floor(Date.now() / 1000));
  const path = `/v/${reminder.vault}/q/${reminder.question}`;
  const options: Shown = {
    body,
    icon: "/icon-192.png",
    badge: "/badge.png",
    // The newest one about a request says all there is to know.
    tag: path,
    renotify: true,
    data: { path },
  };
  event.waitUntil(worker.registration.showNotification(title, options));
});

worker.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { path } = event.notification.data as Shown["data"];
  event.waitUntil(show(path));
});

/** A page that already shows the request comes to the front. Any other may have a half-written answer. */
async function show(path: string): Promise<void> {
  const pages = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
  const open = pages.find(({ url }) => new URL(url).pathname === path);
  if (open) await open.focus();
  else await worker.clients.openWindow(path);
}
