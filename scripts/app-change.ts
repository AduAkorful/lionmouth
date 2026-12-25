/**
 * Four people use the real app, each in their own browser, on Stellar's test network. Three of them
 * share a vault that can't pay anyone yet. They add its first payee, and give the place of one of them
 * to the fourth, who then signs a payment. At the end another one gets a quantum-safe key and keeps
 * their wallet.
 *
 * It needs Chrome, and the app has to be built first. Their test wallets are made by the app, and are
 * gone when the browser closes.
 */
import type { VaultView } from "@lionmouth/shared";
import type { Locator, Page } from "playwright-core";

import {
  ask,
  createTogether,
  makeKey,
  PATIENCE,
  pay,
  press,
  seal,
  SIGNERS,
  UNIT,
  UNTIL_OPEN,
  withApp,
} from "./people.ts";
import { expect, say, step } from "./report.ts";
import { newAccount, txLink, xlmBalance } from "./testnet.ts";

say("Changing a multisig in four browsers, on Stellar testnet. This takes about fifteen minutes.");

await withApp(async ({ origin, newPerson }) => {
  const [ama, kofi, esi, yaw] = await Promise.all(["Ama", "Kofi", "Esi", "Yaw"].map(newPerson));
  const people = { Ama: ama!, Kofi: kofi!, Esi: esi!, Yaw: yaw! };
  const vault = await createTogether(origin, people, { payee: false });
  const home = `${origin}/v/${vault}`;
  const kwik = (await newAccount()).publicKey();

  step("Yaw's wallet makes a quantum-safe key. Yaw tells Ama and Kofi both of its codes");
  await people.Yaw.goto(`${origin}/vaults`);
  await people.Yaw.getByRole("button", { name: "Connect a wallet" }).first().click();
  await people.Yaw.getByRole("button", { name: "Test wallet" }).click();
  await people.Yaw.getByLabel("Give it a name").fill("Yaw");
  await press(people.Yaw, "Make it");
  const wallet = await codesOf(people.Yaw, "Yaw");

  step("It can't pay anyone yet, so Ama asks for the first payee. Kofi asks for another signer");
  await people.Ama.goto(home);
  await people.Ama.getByRole("heading", { name: "It can't pay anyone yet" }).waitFor();
  const add = await askFor(people.Ama, "Ask the signers", "Add Kwik Print");
  await people.Kofi.goto(`${home}/signers`);
  const replace = await askFor(people.Kofi, "Ask for a change", "Replace Esi");
  await people.Esi.goto(`${home}/ask`);
  const refund = await ask(people.Esi, "Lamps", "In an hour");

  step("Each of them writes the changes down alone");
  await Promise.all(
    SIGNERS.map(async (name) => {
      const page = people[name];
      await page.goto(add);
      await page.getByLabel("Which change?").selectOption("Add a payee");
      await page.getByLabel("What are they called?").fill("Kwik Print");
      await page.getByLabel("Stellar address of Kwik Print").fill(kwik);
      await seal(page, `allow payments to Kwik Print at ${kwik}`);
      if (name === "Esi") return;
      await page.goto(replace);
      await page.getByLabel("Which change?").selectOption("Replace a signer");
      await page.getByRole("radio", { name: "Esi" }).check();
      await page.getByLabel("Who takes it?").fill("Yaw");
      await page.getByLabel("The address of Yaw's wallet").fill(wallet.address);
      await press(page, "They have a quantum-safe key too");
      await page.getByLabel("Their quantum-safe key").fill(wallet.key);
      await seal(page, `replace signer Esi, new signer Yaw at ${wallet.address}`);
    }),
  );

  step("The answers open. Both changes wait, even the one that everyone agreed on");
  await Promise.all([people.Ama.goto(add), people.Kofi.goto(replace), people.Esi.goto(replace)]);
  await heading(people.Ama, /^Kwik Print will be added to the payees /);
  await people.Ama.getByText("A change always waits").waitFor();
  await heading(people.Kofi, /^Esi will be replaced by Yaw /);
  await people.Esi.getByRole("button", { name: "Stop this change" }).waitFor();
  say("  Any of the three could stop them now. Nobody does");
  await heading(people.Ama, "Kwik Print was added to the payees");
  await heading(people.Kofi, "Esi was replaced by Yaw");
  await people.Kofi.getByRole("button", { name: "Copy the link for them" }).waitFor();

  step("Esi doesn't sign any more, and what was still open is called off");
  await people.Esi.goto(refund);
  await heading(people.Esi, "Called off, so nothing happened");
  await people.Yaw.goto(`${home}/signers`);
  await people.Yaw.getByRole("rowheader", { name: "Yaw you" }).waitFor();
  expect(
    (await people.Esi.getByRole("link", { name: "Ask the signers" }).count()) === 0,
    "Esi can't ask for anything",
  );

  step("Yaw asks for a payment to Kwik Print, and signs it with the others");
  await people.Yaw.goto(`${home}/ask`);
  const invoice = await ask(people.Yaw, "Invoice 7");
  await Promise.all(
    [people.Ama, people.Kofi, people.Yaw].map((page) => pay(page, invoice, "Kwik Print", 250)),
  );
  const before = await xlmBalance(kwik);
  await people.Yaw.goto(invoice);
  await heading(people.Yaw, "Kwik Print was paid 250 XLM");
  expect((await xlmBalance(kwik)) - before === 250n * UNIT, "Kwik Print received 250 XLM");

  step("Kofi's wallet makes a quantum-safe key too. Kofi asks the others to add it");
  await people.Kofi.goto(`${home}/signers`);
  await people.Kofi.getByText("1 of 3 signers has a quantum-safe key. Once 2 have one").waitFor();
  await press(people.Kofi, "Show my quantum-safe key");
  await makeKey(people.Kofi);
  const copy = people.Kofi.getByRole("button", { name: "Copy", exact: true });
  const key = await copied(people.Kofi, copy);
  await people.Kofi.getByRole("link", { name: "Ask them to add it" }).click();
  const secure = await ask(people.Kofi, null);
  const { signers } = await read(origin, vault);
  const change = `replace signer Kofi, new signer Kofi at ${signers[1]!.wallet}`;
  expect(
    (await people.Kofi.getByLabel("Your quantum-safe key").inputValue()) === key,
    "Kofi's own answer is filled in, with the key that Kofi's wallet made",
  );
  await seal(people.Kofi, change);
  say("  Kofi tells the others its code, and they fill it in themselves");
  await Promise.all(
    [people.Ama, people.Yaw].map(async (page) => {
      await page.goto(secure);
      await page.getByLabel("Which change?").selectOption("Give a signer a quantum-safe key");
      await page.getByRole("radio", { name: "Kofi" }).check();
      await page.getByLabel("The quantum-safe key of Kofi").fill(key);
      await seal(page, change);
    }),
  );
  await people.Ama.goto(secure);
  await heading(people.Ama, /^Kofi will be given new keys/);
  await heading(people.Ama, "Kofi was given new keys");
  await people.Ama.goto(`${home}/signers`);
  await people.Ama.getByText("2 of 3 signers have a quantum-safe key, so forged").waitFor();
  say("  Now forged ordinary signatures alone couldn't make anything happen");

  step("Kofi signs a payment with both keys");
  await people.Kofi.goto(`${home}/ask`);
  const last = await ask(people.Kofi, "Invoice 8");
  await Promise.all(
    [people.Ama, people.Kofi, people.Yaw].map((page) => pay(page, last, "Kwik Print", 50)),
  );
  await people.Kofi.goto(last);
  await heading(people.Kofi, "Kwik Print was paid 50 XLM");
  await people.Kofi.getByText("You and Yaw signed with both keys").waitFor();
  await people.Kofi.goto(invoice);
  await people.Kofi.getByText(/^Yaw signed with both keys/).waitFor();
  say("  The payment from before Kofi had one still says that only Yaw signed with both");

  step("Their browsers compare the page with the contract");
  await people.Yaw.getByRole("link", { name: "Rules" }).click();
  await people.Yaw.getByText("It says the same").waitFor({ timeout: PATIENCE });
  for (const page of Object.values(people)) {
    expect((await page.getByRole("alert").count()) === 0, "nobody is warned about anything");
  }
  for (const { label, history } of (await read(origin, vault)).questions) {
    for (const { kind, transaction } of history) {
      say(`  ${`${label}, ${kind}`.padEnd(24)} ${txLink(transaction)}`);
    }
  }
});

async function read(origin: string, vault: string): Promise<VaultView> {
  return (await fetch(`${origin}/api/vaults/${vault}`)).json() as Promise<VaultView>;
}

/** What a button puts on the clipboard. */
async function copied(page: Page, button: Locator): Promise<string> {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await button.click();
  return page.evaluate(() => navigator.clipboard.readText());
}

/** What someone reads out to the others, copied from their own wallet's window. */
async function codesOf(page: Page, name: string): Promise<{ address: string; key: string }> {
  await page.getByRole("banner").getByRole("button", { name }).click();
  await press(page, "Show it");
  await makeKey(page);
  const copies = page.getByRole("dialog").getByRole("button", { name: /^Copy/ });
  await copies.nth(1).waitFor();
  const address = await copied(page, copies.first());
  const key = await copied(page, copies.last());
  expect(/^G[A-Z2-7]{55}$/.test(address), "one is an address");
  expect(/^[0-9a-f]{64}$/.test(key), "and the other a key");
  await page.keyboard.press("Escape");
  return { address, key };
}

/** Asks for a change with the one link that the page has for it. */
async function askFor(page: Page, link: string, label: string): Promise<string> {
  await page.getByRole("link", { name: link }).click();
  const question = await ask(page, label);
  say(`  "${label}"`);
  return question;
}

async function heading(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole("heading", { name }).waitFor({ timeout: UNTIL_OPEN });
  say(`  ${await page.getByRole("heading", { level: 1 }).innerText()}`);
}
