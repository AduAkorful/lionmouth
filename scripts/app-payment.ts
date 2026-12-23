/**
 * Three people use the real app, each in their own browser, on Stellar's test network. They create a
 * vault together, one of them with a quantum-safe key. Then they ask for three payments: one that
 * everyone agrees on, one where a signer was fooled, and one that is stopped. They also run a contract
 * with it: they set a fee, and move money into a pool.
 *
 * It needs Chrome, and the app has to be built first. Their test wallets are made by the app, and are
 * gone when the browser closes.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { VaultView } from "@lionmouth/shared";
import { type Browser, chromium, type Page } from "playwright-core";

import { type Backend, killBackend, startBackend } from "./backend.ts";
import { expect, say, step, xlm } from "./report.ts";
import { contractLink, txLink, XLM, xlmBalance } from "./testnet.ts";

const UNIT = 10_000_000n;
/** Creating a vault waits for two transactions, and the network can be slow. */
const PATIENCE = 60_000;
/** The questions open three minutes after they are asked. */
const UNTIL_OPEN = 5 * 60_000;
const NAMES = ["Ama", "Kofi", "Esi"] as const;
type Name = (typeof NAMES)[number];

const started = Date.now();
say(
  "Three people, three browsers and one vault, on Stellar testnet. This takes about seven minutes.",
);

const folder = await mkdtemp(join(tmpdir(), "lionmouth-"));
const errors: string[] = [];
let backend: Backend | null = null;
let browser: Browser | null = null;
try {
  backend = await startBackend({ database: join(folder, "copy.db") });
  browser = await chromium.launch({ channel: "chrome" });
  await run(backend.origin, browser);
} finally {
  await browser?.close();
  if (backend) await killBackend(backend);
  await rm(folder, { recursive: true });
}

async function run(origin: string, browser: Browser): Promise<void> {
  const people = Object.fromEntries(
    await Promise.all(NAMES.map(async (name) => [name, await newPerson(browser, name)])),
  ) as Record<Name, Page>;
  const { Ama: ama, Kofi: kofi, Esi: esi } = people;

  step("Ama writes the terms of a new vault");
  await ama.goto(`${origin}/new`);
  await ama.getByLabel("What is the vault called?").fill("Studio vault");
  for (const [i, name] of NAMES.entries()) {
    await ama.getByLabel(i === 0 ? "Your name" : `Signer ${i + 1}`, { exact: true }).fill(name);
  }
  await press(ama, "Continue");
  await ama.getByLabel("2 of 3").check();
  await ama.getByLabel("1 minute").check();
  await press(ama, "Continue");
  await press(ama, "Make a test payee");
  // It exists on Stellar once its address is filled in.
  await ama.locator('input[value="Acme"]').waitFor({ timeout: PATIENCE });
  await press(ama, "Add a test contract");
  await press(ama, "Continue");
  await press(ama, "Make the invite link");
  await ama.waitForURL(/\/join\//);
  const invite = ama.url();

  step("Everyone opens the link, makes a test wallet and joins with it. Esi's is quantum-safe");
  for (const name of NAMES) {
    const page = people[name];
    await page.goto(invite);
    await page.getByRole("button", { name: new RegExp(`That's me.*${name}`) }).click();
    if (name === "Esi") await page.getByLabel("Give it a quantum-safe key as well").check();
    // The app suggests the name they picked, and goes on with joining once there is a wallet.
    await press(page, "Make it");
    await sign(page);
    await page.getByRole("heading", { name: /You're in|Everyone is in/ }).waitFor();
    say(`  ${name} is in`);
  }

  step("Ama creates the vault and pays 1,000 XLM into it");
  await press(ama, "Create the vault");
  await ama.getByText("it is exactly what everyone signed").waitFor({ timeout: PATIENCE });
  await ama.getByRole("link", { name: "Add money" }).click();
  const vault = /\/v\/(C\w+)/.exec(ama.url())![1]!;
  say(`  Vault    ${contractLink(vault)}`);
  await ama.getByLabel("Amount").fill("1000");
  await press(ama, "Send to the vault");
  await sign(ama);
  await ama.getByText("Sent. 1,000 XLM went into").waitFor({ timeout: PATIENCE });
  expect((await xlmBalance(vault)) === 1_000n * UNIT, "the vault holds 1,000 XLM");

  step("They ask for three payments and two calls. The requests don't say what to do");
  const questions: Record<string, string> = {};
  const ask = async (name: Name, label: string) => {
    const page = people[name];
    await page.goto(`${origin}/v/${vault}/ask`);
    await page.getByLabel("What needs doing").fill(label);
    await page.getByLabel("In 3 minutes").check();
    await press(page, "Ask the signers");
    await sign(page);
    await page.waitForURL(/\/q\/\d+$/, { timeout: PATIENCE });
    questions[label] = page.url();
    say(`  ${name} asks "${label}"`);
  };
  // One after the other. Of two that ask at the same moment, one has to sign again.
  await ask("Ama", "Invoice 1042");
  await ask("Kofi", "December rent");
  await ask("Ama", "New printer");
  await ask("Kofi", "The fee for January");
  await ask("Esi", "Put savings to work");

  step("Each of them answers alone. Esi has a fake copy of the rent and the printer");
  await Promise.all(
    NAMES.map(async (name) => {
      const page = people[name];
      const fooled = name === "Esi";
      await pay(page, questions["Invoice 1042"]!, 250);
      await pay(page, questions["December rent"]!, fooled ? 900 : 100);
      await pay(page, questions["New printer"]!, fooled ? 500 : 50);
      await call(page, questions["The fee for January"]!, "set_fee", async () => {
        await page.getByLabel("owner").selectOption(vault);
        await page.getByLabel("bps").fill("200");
      });
      await call(page, questions["Put savings to work"]!, "deposit", async () => {
        await page.getByLabel("owner").selectOption(vault);
        await page.getByLabel("token").selectOption(XLM);
        await page.getByLabel("amount", { exact: true }).fill("400 XLM");
        // The contract itself says what it would take, so nobody has to find that out by hand.
        await press(page, "Try it out");
        await page.getByText("takes 400 XLM to Pool from the vault").waitFor();
        await press(page, "Correct it");
        await press(page, "Try it out");
        await page.getByText("It works. It takes 400 XLM to Pool.").waitFor();
      });
      say(`  ${name} has signed all five`);
    }),
  );

  step("The answers open");
  await Promise.all([
    ama.goto(questions["Invoice 1042"]!),
    kofi.goto(questions["December rent"]!),
    esi.goto(questions["New printer"]!),
  ]);
  await ama
    .getByRole("heading", { name: "Acme was paid 250 XLM" })
    .waitFor({ timeout: UNTIL_OPEN });
  say("  Invoice 1042: everyone agreed, so Acme was paid at once");
  for (const [label, title] of [
    ["The fee for January", "The vault called set_fee on Pool"],
    ["Put savings to work", "The vault called deposit on Pool"],
  ] as const) {
    await ama.goto(questions[label]!);
    await ama.getByRole("heading", { name: title }).waitFor({ timeout: UNTIL_OPEN });
    say(`  ${label}: ${title}`);
  }
  await kofi.getByRole("heading", { name: /Acme gets 100 XLM/ }).waitFor({ timeout: UNTIL_OPEN });
  say("  December rent: Esi differs, so it waits");
  await esi.getByRole("button", { name: "Stop this payment" }).click({ timeout: UNTIL_OPEN });
  await esi.getByRole("dialog").getByRole("button", { name: "Stop this payment" }).click();
  await sign(esi);
  await esi.getByRole("heading", { name: /Stopped/ }).waitFor({ timeout: PATIENCE });
  say("  New printer: Esi stopped it");
  await kofi
    .getByRole("heading", { name: "Acme was paid 100 XLM" })
    .waitFor({ timeout: UNTIL_OPEN });
  say("  December rent: nobody stopped it, so Acme was paid after the wait");

  step("Their browsers compare the page with the vault itself");
  await ama.getByRole("link", { name: "Rules" }).click();
  await ama.getByText("it says the same as this page").waitFor({ timeout: PATIENCE });
  for (const page of [ama, kofi, esi]) {
    expect((await page.getByRole("alert").count()) === 0, "nobody is warned about anything");
  }

  expect((await xlmBalance(vault)) === 250n * UNIT, "exactly 750 XLM left the vault");
  const view = (await (await fetch(`${origin}/api/vaults/${vault}`)).json()) as VaultView;
  for (const { label, history } of view.questions) {
    for (const { kind, transaction } of history) {
      say(`  ${`${label}, ${kind}`.padEnd(24)} ${txLink(transaction)}`);
    }
  }
  expect(
    errors.length === 0,
    `no errors in any browser${errors.map((e) => `\n    ${e}`).join("")}`,
  );
  say(`\nThe vault holds ${xlm(await xlmBalance(vault))}.`);
  say(`Done in ${Math.round((Date.now() - started) / 1000)} seconds.`);
}

/** Someone with a computer of their own: nothing is shared between two of them. */
async function newPerson(browser: Browser, name: Name): Promise<Page> {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(PATIENCE);
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${name}: ${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
  return page;
}

function press(page: Page, name: string): Promise<void> {
  return page.getByRole("button", { name, exact: true }).click();
}

/** Approves what the test wallet asks. */
function sign(page: Page): Promise<void> {
  return page.getByRole("dialog").getByRole("button", { name: "Sign", exact: true }).click();
}

async function pay(page: Page, question: string, amount: number): Promise<void> {
  await page.goto(question);
  await page.getByLabel("Pay someone").check();
  await page.getByLabel("Acme").check();
  await page.getByLabel("Amount").fill(String(amount));
  await seal(page, `pay Acme ${amount} XLM`);
}

/** Picks one of the pool's functions. `fill` gives it its values. */
async function call(
  page: Page,
  question: string,
  name: string,
  fill: () => Promise<void>,
): Promise<void> {
  await page.goto(question);
  await page.getByLabel("Call a contract").check();
  await page.getByLabel("What should Pool do?").selectOption(name);
  await fill();
  await seal(page, `on Pool, call ${name}`);
}

/** Signs what was filled in, and then approves handing it in. */
async function seal(page: Page, words: string): Promise<void> {
  await press(page, "Sign and seal");
  await page.getByRole("dialog").getByText(words).waitFor();
  await sign(page);
  await page.getByRole("dialog").getByText("Hand in your locked answer").waitFor();
  await sign(page);
  await press(page, "Show what you signed");
  await page.getByText(`You signed: ${words}`).waitFor();
}
