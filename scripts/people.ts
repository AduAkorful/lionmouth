/** People who use the real app, each in a browser of their own, on Stellar's test network. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core";

import { type Backend, killBackend, startBackend } from "./backend.ts";
import { expect, say, step } from "./report.ts";
import { contractLink, xlmBalance } from "./testnet.ts";

export const UNIT = 10_000_000n;
/** Creating a vault waits for two transactions, and the network can be slow. */
export const PATIENCE = 60_000;
/** The questions open three minutes after they are asked. */
export const UNTIL_OPEN = 5 * 60_000;
export const SIGNERS = ["Ama", "Kofi", "Esi"] as const;

/** Where people meet: a backend with the app on it, and a browser. */
export interface App {
  origin: string;
  /** Someone with a computer of their own: nothing is shared between two of them. */
  newPerson(name: string): Promise<Page>;
  /**
   * The same with a profile on disk. Chrome shows notifications only to someone who has one, and nobody
   * has to press Allow here.
   */
  newOwner(name: string): Promise<Page>;
}

/**
 * Starts the app with an empty database, lets `use` do something with it, and cleans up. It fails if
 * anything went wrong in anyone's browser.
 */
export async function withApp(use: (app: App) => Promise<void>): Promise<void> {
  const started = Date.now();
  const folder = await mkdtemp(join(tmpdir(), "lionmouth-"));
  const errors: string[] = [];
  let backend: Backend | null = null;
  let browser: Browser | null = null;
  const profiles: BrowserContext[] = [];
  try {
    backend = await startBackend({ database: join(folder, "copy.db") });
    browser = await chromium.launch({ channel: "chrome" });
    const { origin } = backend;
    const together = browser;
    await use({
      origin,
      newPerson: async (name) => follow(await together.newContext(CALM), name, errors),
      newOwner: async (name) => {
        const options = { ...CALM, channel: "chrome" };
        const profile = await chromium.launchPersistentContext(join(folder, name), options);
        profiles.push(profile);
        await profile.grantPermissions(["notifications"], { origin });
        return follow(profile, name, errors);
      },
    });
    expect(
      errors.length === 0,
      `no errors in any browser${errors.map((e) => `\n    ${e}`).join("")}`,
    );
    say(`\nDone in ${Math.round((Date.now() - started) / 1000)} seconds.`);
  } finally {
    await Promise.all([browser, ...profiles].map((one) => one?.close()));
    if (backend) await killBackend(backend);
    await rm(folder, { recursive: true });
  }
}

const CALM = { reducedMotion: "reduce" } as const;

/** Opens a page, and notes down whatever goes wrong in it. */
async function follow(context: BrowserContext, name: string, errors: string[]): Promise<Page> {
  const page = await context.newPage();
  page.setDefaultTimeout(PATIENCE);
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${name}: ${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
  return page;
}

/**
 * Ama, Kofi and Esi create a vault together and put 1,000 XLM into it. It waits for a minute. It can
 * pay Acme, unless `payee` is false.
 */
export async function createTogether(
  origin: string,
  people: Record<(typeof SIGNERS)[number], Page>,
  { payee = true, contract = false } = {},
): Promise<string> {
  const { Ama: ama } = people;
  step("Ama writes the terms of a new multisig");
  await ama.goto(`${origin}/new`);
  await ama.getByLabel("What is it called?").fill("Studio money");
  for (const [i, name] of SIGNERS.entries()) {
    await ama.getByLabel(i === 0 ? "Your name" : `Signer ${i + 1}`, { exact: true }).fill(name);
  }
  await press(ama, "Continue");
  await ama.getByLabel("2 of 3").check();
  await ama.getByLabel("1 minute").check();
  await press(ama, "Continue");
  if (payee) {
    await press(ama, "Make a test payee");
    // It exists on Stellar once its address is filled in.
    await ama.locator('input[value="Acme"]').waitFor({ timeout: PATIENCE });
  }
  if (contract) await press(ama, "Add a test contract");
  await press(ama, "Continue");
  await press(ama, "Make the invite link");
  await ama.waitForURL(/\/join\//);
  const invite = ama.url();

  step(
    "Everyone opens the link, makes a test wallet and joins. Esi's makes a quantum-safe key too",
  );
  for (const name of SIGNERS) {
    const page = people[name];
    await page.goto(invite);
    if (name !== "Esi") await page.getByLabel("Join with a quantum-safe key too").uncheck();
    await page.getByRole("button", { name: new RegExp(`That's me.*${name}`) }).click();
    await page.getByRole("button", { name: "Test wallet" }).click();
    // The app suggests the name they picked, and goes on with joining once there is a wallet.
    await press(page, "Make it");
    if (name === "Esi") await makeKey(page);
    await page.getByRole("dialog").getByText("Join Studio money").waitFor({ timeout: PATIENCE });
    await sign(page);
    await page.getByRole("heading", { name: /You're in|Everyone is in/ }).waitFor();
    say(`  ${name} is in`);
  }

  step("Ama creates the multisig and pays 1,000 XLM into it");
  await press(ama, "Create the multisig");
  await ama.getByText("It is exactly what everyone signed").waitFor({ timeout: PATIENCE });
  await ama.getByRole("link", { name: "Add money" }).click();
  const vault = /\/v\/(C\w+)/.exec(ama.url())![1]!;
  say(`  Vault    ${contractLink(vault)}`);
  await ama.getByLabel("Amount").fill("1000");
  await press(ama, "Send to the multisig");
  await sign(ama);
  await ama.getByText("Sent. 1,000 XLM went into").waitFor({ timeout: PATIENCE });
  expect((await xlmBalance(vault)) === 1_000n * UNIT, "the vault holds 1,000 XLM");

  return vault;
}

export function press(page: Page, name: string): Promise<void> {
  return page.getByRole("button", { name, exact: true }).click();
}

/** Approves what the test wallet asks. */
export function sign(page: Page): Promise<void> {
  return page.getByRole("dialog").getByRole("button", { name: "Sign", exact: true }).click();
}

/** What a wallet signs to make its quantum-safe key. */
const forKey = (page: Page) =>
  page.getByRole("dialog").getByText("Make my quantum-safe key for Lionmouth");

/** Has a test wallet make its quantum-safe key. */
export async function makeKey(page: Page): Promise<void> {
  await forKey(page).waitFor({ timeout: PATIENCE });
  await sign(page);
}

/**
 * Asks the signers something, from the screen for that. Returns where it can be answered. Without a
 * name, it keeps the one that the page filled in.
 */
export async function ask(
  page: Page,
  label: string | null,
  opens = "In 3 minutes",
): Promise<string> {
  if (label !== null) {
    await page.getByLabel(/^What (needs doing|should change|needs paying)/).fill(label);
  }
  await page.getByLabel(opens).check();
  await press(page, "Ask the signers");
  await sign(page);
  await page.waitForURL(/\/q\/\d+$/, { timeout: PATIENCE });
  return page.url();
}

/** Says that someone gets this much XLM. */
export async function pay(
  page: Page,
  question: string,
  payee: string,
  amount: number,
): Promise<void> {
  await page.goto(question);
  await page.getByLabel("Pay someone").check();
  await page.getByLabel(payee).check();
  await page.getByLabel("Amount").fill(String(amount));
  await seal(page, `pay ${payee} ${amount} XLM`);
}

/** Signs what was filled in, and then approves handing it in. */
export async function seal(page: Page, words: string): Promise<void> {
  const answer = page.getByRole("dialog").getByText(words);
  await press(page, "Sign and seal");
  // Whoever has a quantum-safe key makes it again after each time the page was loaded.
  await answer.or(forKey(page)).waitFor();
  if (await forKey(page).isVisible()) await sign(page);
  await answer.waitFor();
  await sign(page);
  await page.getByRole("dialog").getByText("Hand in your locked answer").waitFor();
  await sign(page);
  await press(page, "Show what you signed");
  await page.getByText(`You signed: ${words}`).waitFor();
}
