/**
 * Three people let the real app remind them, each on their own device. The reminders are real ones: they
 * go from the backend through Google's notification service to Chrome, and nothing here stands in for
 * any of that. Each of them only looks at what arrives, with the app itself closed.
 *
 * It needs Chrome, and the app has to be built first. Everyone's browser profile is deleted afterwards.
 */
import { setTimeout as sleep } from "node:timers/promises";

import type { Page } from "playwright-core";

import {
  ask,
  createTogether,
  PATIENCE,
  pay,
  press,
  sign,
  SIGNERS,
  UNTIL_OPEN,
  withApp,
} from "./people.ts";
import { expect, say, step } from "./report.ts";

type Name = (typeof SIGNERS)[number];

/** In milliseconds. Google usually takes a second or two. */
const DELIVERY = 30_000;

say(
  "Three people, three devices and their reminders, on Stellar testnet. This takes five minutes.",
);

await withApp(async ({ origin, newOwner }) => {
  const people = Object.fromEntries(
    await Promise.all(SIGNERS.map(async (name) => [name, await newOwner(name)])),
  ) as Record<Name, Page>;
  const { Ama: ama, Kofi: kofi, Esi: esi } = people;
  const vault = await createTogether(origin, people);

  step("Each of them turns on reminders");
  // Kofi and Esi are still on the page where they joined. Ama does it in her account.
  for (const page of [kofi, esi]) {
    await press(page, "Remind me on this device");
    await page.getByText("Reminders are on").waitFor({ timeout: PATIENCE });
  }
  await ama.locator("button.me").click();
  await press(ama, "Turn on");
  await ama.getByRole("button", { name: "Turn off", exact: true }).waitFor({ timeout: PATIENCE });

  step("Ama asks for a payment");
  // They close the app, so that only the browser itself can tell them.
  for (const page of [kofi, esi]) await page.goto("about:blank");
  await ama.goto(`${origin}/v/${vault}/ask`);
  const question = await ask(ama, "Invoice 1042");
  for (const name of ["Kofi", "Esi"] as const) {
    const said = await arrives(origin, people[name], /^Invoice 1042\. Answer before /);
    say(`  ${name}'s device says: ${said}`);
  }

  step("Everyone answers. Esi was given another amount, so it has to wait");
  await pay(ama, question, "Acme", 100);
  await pay(kofi, question, "Acme", 100);
  await pay(esi, question, "Acme", 900);
  for (const page of [ama, kofi, esi]) await page.goto("about:blank");
  for (const name of SIGNERS) {
    const said = await arrives(
      origin,
      people[name],
      /^Invoice 1042 is waiting\. You can stop it until /,
      UNTIL_OPEN,
    );
    say(`  ${name}'s device says: ${said}`);
  }

  step("Esi stops it, and nobody hears anything more");
  await esi.goto(question);
  await press(esi, "Stop this payment");
  await esi.getByRole("dialog").getByRole("button", { name: "Stop this payment" }).click();
  await sign(esi);
  await esi.getByRole("heading", { name: /Stopped/ }).waitFor({ timeout: PATIENCE });
  for (const name of SIGNERS) {
    // It can be gone already, because whoever sits at the computer, or its desktop, may clear it.
    const seen = await shown(origin, people[name]);
    expect(
      seen.length <= 1 && seen.every((text) => text.includes(" is waiting. ")),
      `no more than that on ${name}'s device${seen.map((text) => `\n    ${text}`).join("")}`,
    );
  }

  step("Kofi turns them off again");
  await kofi.goto(`${origin}/v/${vault}`);
  await kofi.locator("button.me").click();
  await press(kofi, "Turn off");
  await kofi.getByRole("button", { name: "Turn on", exact: true }).waitFor({ timeout: PATIENCE });
  await ama.goto(`${origin}/v/${vault}/ask`);
  await ask(ama, "December rent");
  say(`  Esi's device says: ${await arrives(origin, esi, /^December rent\. Answer before /)}`);
  const kofis = await shown(origin, kofi);
  expect(!kofis.some((text) => text.includes("December rent")), "Kofi hears nothing about it");
});

/** The notifications that are on someone's screen now, as "title: words". */
async function shown(origin: string, page: Page): Promise<string[]> {
  // Only a page of the app may ask, and this one has nothing of it on it.
  const quiet = await page.context().newPage();
  try {
    await quiet.goto(`${origin}/mark.svg`);
    return await quiet.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const all = (await registration?.getNotifications()) ?? [];
      return all.map(({ title, body }) => `${title}: ${body}`);
    });
  } finally {
    await quiet.close();
  }
}

/** Waits for a notification with these words, and returns all it says. */
async function arrives(origin: string, page: Page, words: RegExp, within = DELIVERY) {
  const until = Date.now() + within;
  while (Date.now() < until) {
    const found = (await shown(origin, page)).find((text) =>
      words.test(text.replace("Studio money: ", "")),
    );
    if (found) return found;
    await sleep(1_000);
  }
  throw new Error(`No reminder like ${String(words)} came.`);
}
