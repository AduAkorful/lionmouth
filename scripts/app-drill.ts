/**
 * Three signers run a fire drill in the real app, each in their own browser, on Stellar's test network.
 * One of them checks their practice bill, one doesn't, and one never answers. Then somebody who isn't a
 * signer downloads the records of it.
 *
 * It needs Chrome, and the app has to be built first. Their test wallets are made by the app, and are
 * gone when the browser closes.
 */
import { readFile } from "node:fs/promises";

import type { VaultView } from "@lionmouth/shared";
import type { Page } from "playwright-core";

import { createTogether, PATIENCE, press, sign, UNIT, UNTIL_OPEN, withApp } from "./people.ts";
import { expect, say, step } from "./report.ts";
import { txLink, xlmBalance } from "./testnet.ts";

say("A fire drill in four browsers, on Stellar testnet. This takes about five minutes.");

await withApp(async ({ origin, newPerson }) => {
  const [ama, kofi, esi, visitor] = await Promise.all(
    ["Ama", "Kofi", "Esi", "Visitor"].map(newPerson),
  );
  const people = { Ama: ama!, Kofi: kofi!, Esi: esi! };
  const vault = await createTogether(origin, people);
  const home = `${origin}/v/${vault}`;

  step("Ama starts a fire drill");
  await people.Ama.goto(`${home}/signers`);
  await people.Ama.getByRole("link", { name: "Start a fire drill" }).click();
  await people.Ama.getByLabel("In 3 minutes").check();
  await press(people.Ama, "Start the drill");
  await sign(people.Ama);
  await people.Ama.waitForURL(/\/q\/\d+$/, { timeout: PATIENCE });
  const drill = people.Ama.url();
  await people.Kofi.goto(drill);

  step("Ama compares the account on the bill with the multisig's own list. Kofi gets it wrong");
  const isReal = async (page: Page) => {
    const bill = await addressIn(page, page.getByLabel("Your practice bill"));
    await press(page, "Look up Acme on this multisig's list");
    const listed = await addressIn(page, page.locator(".known"));
    expect(bill.slice(0, 4) === listed.slice(0, 4), "both accounts begin with the same letters");
    expect(bill.slice(-4) === listed.slice(-4), "and end with the same letters");
    return bill === listed;
  };
  const [first, second] = [await isReal(people.Ama), await isReal(people.Kofi)];
  say(`  Ama's bill is ${first ? "real" : "false"}, and Kofi's is ${second ? "real" : "false"}`);
  await answer(people.Ama, first);
  await answer(people.Kofi, !second);

  step("The answers open");
  const heading = people.Ama.getByRole("heading", { name: "1 of 3 passed" });
  await heading.waitFor({ timeout: UNTIL_OPEN });
  const rows = await people.Ama.getByRole("table", { name: "How each signer did" })
    .getByRole("row")
    .allInnerTexts();
  for (const row of rows) say(`  ${row.replace(/\s+/g, " ")}`);
  await people.Ama.getByText("Esi didn't sign").waitFor();
  expect((await xlmBalance(vault)) === 1_000n * UNIT, "the multisig still holds 1,000 XLM");

  step("Somebody who isn't a signer downloads the records");
  await visitor!.goto(home);
  const [download] = await Promise.all([
    visitor!.waitForEvent("download"),
    press(visitor!, "Download records"),
  ]);
  const records = await readFile(await download.path(), "utf8");
  say(`  ${download.suggestedFilename()}`);
  const [, amas, kofis, esis] = records.split("\r\n");
  expect(amas!.includes(`Right, the bill was ${first ? "real" : "false"}`), "Ama got it right");
  expect(kofis!.includes(`Wrong, the bill was ${second ? "real" : "false"}`), "Kofi got it wrong");
  expect(esis!.includes("Didn't sign"), "and Esi didn't sign");

  const view = (await (await fetch(`${origin}/api/vaults/${vault}`)).json()) as VaultView;
  for (const { kind, transaction } of view.questions[0]!.history) {
    expect(records.includes(transaction), `the records have the proof of "${kind}"`);
    say(`  ${kind.padEnd(10)} ${txLink(transaction)}`);
  }
});

async function answer(page: Page, isReal: boolean): Promise<void> {
  await page.getByLabel(isReal ? "It's real" : "It's false").check();
  await press(page, "Sign and seal");
  await page.getByRole("dialog").getByText("pay Acme 0.000").waitFor();
  await sign(page);
  await page.getByRole("dialog").getByText("Hand in your locked answer").waitFor();
  await sign(page);
  await page.getByRole("button", { name: "Show what you signed" }).waitFor();
}

/** The whole address somewhere on a page. */
async function addressIn(page: Page, place: ReturnType<Page["locator"]>): Promise<string> {
  const text = await place.locator(".address-text").innerText();
  const address = text.replace(/\s/g, "");
  expect(/^G[A-Z2-7]{55}$/.test(address), `${page.url()} shows a whole address`);
  return address;
}
