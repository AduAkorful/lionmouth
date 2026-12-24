/**
 * Runs Lionmouth on Stellar's public test network, from an empty vault to a finished payment, and
 * tries to cheat it along the way.
 *
 * Every account is new and holds free test money. Their keys are never saved or printed.
 */
import type { Keypair } from "@stellar/stellar-sdk";

import {
  openAnswers,
  sealAnswer,
  VaultClient,
  type Answer,
  type Payment,
  type Seal,
  type SealedAnswer,
} from "@lionmouth/shared";

import { expect, say, step, xlm } from "./report.ts";
import {
  as,
  contractLink,
  createVault,
  newAccount,
  sendXlm,
  server,
  txLink,
  upload,
  waitForLedger,
  xlmBalance,
} from "./testnet.ts";

const UNIT = 10_000_000n;
/** Long enough to ask four questions, seal nine answers and try a trick before sealing closes. */
const NOTICE = 180;
/** For this long after the opening time, no signer can give up on a question. */
const HEAD_START = 600;

const started = Date.now();
say("Lionmouth on Stellar testnet. This takes about a quarter of an hour.");

// Ama, Kofi and Esi share a vault. The helper has no rights over it: it only pays network fees.
const [ama, kofi, esi, helper, acme, landlord] = await Promise.all([
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
]);
const people = { Ama: ama, Kofi: kofi, Esi: esi };
type Name = keyof typeof people;

step("Create a vault where two of three signers must match");
const code = await upload("vault");
const { vault: vaultId, hash: creation } = await createVault(helper, code.wasmHash, {
  signers: people,
  payees: { Acme: acme, "Osu Landlord": landlord },
});
say(`  Vault    ${contractLink(vaultId)}`);
say(`  Created  ${txLink(creation)}`);
say(`  Code     ${code.wasmHash}`);
say(`  Uploaded ${code.transaction ? txLink(code.transaction) : "before, so it is there already"}`);
say(`  Funded   ${txLink(await sendXlm(helper, vaultId, 6_000n * UNIT))}`);

const reader = vaultAs(helper);
const settings = (await reader.settings()).result;
const payees = (await reader.payees()).result;

step("Ask four questions. None of them says who to pay or how much");
const opensAt = Math.floor(Date.now() / 1000) + NOTICE;
const invoice = await ask("Ama", "Invoice 1042");
const rent = await ask("Kofi", "December rent");
const repairs = await ask("Ama", "Studio repairs");
const lights = await ask("Kofi", "Studio lights");

const honest: Payment = { payee: "Acme", asset: "XLM", amount: 5_000n * UNIT };
const correct: Payment = { payee: "Osu Landlord", asset: "XLM", amount: 800n * UNIT };
// A thief sent Ama a fake message saying the rent goes to Acme this month.
const fooled: Payment = { payee: "Acme", asset: "XLM", amount: 800n * UNIT };
const repair: Payment = { payee: "Acme", asset: "XLM", amount: 300n * UNIT };
const lamp: Payment = { payee: "Acme", asset: "XLM", amount: 200n * UNIT };

step("Each signer seals an answer without seeing the others");
const sealed = await Promise.all([
  seal(invoice, "Ama", honest),
  seal(invoice, "Kofi", honest),
  seal(invoice, "Esi", honest),
]);

step("A stranger hands in Ama's old signature as her answer to the other question");
await replay(rent, sealed[0]!);
await Promise.all([seal(rent, "Ama", fooled), seal(rent, "Kofi", correct)]);
say("  Ama's one answer was still hers to give");

step("Kofi agrees with Ama on the repairs, but hides it: his locked copy is noise");
const repairAnswers = (
  await Promise.all([seal(repairs, "Ama", repair), seal(repairs, "Kofi", repair, true)])
).map((s) => s.answer);

step("Ama and Kofi agree on the lights. Esi hasn't answered");
await Promise.all([seal(lights, "Ama", lamp), seal(lights, "Kofi", lamp)]);

step("Try to cheat before the answers open");
const own = sealed.map((s) => s.answer);
await refused("Open the invoice early", invoice, own);

await waitForLedger(opensAt);

step("Open the rent. One signer was fooled, so nothing moves");
const rentAnswers = await readFromChain(rent);
const rentOpened = await (
  await reader.open({ question: rent, answers: rentAnswers })
).signAndSend();
say(
  `  ${describe(rentOpened.result.unwrap())}  ${txLink(rentOpened.sendTransactionResponse!.hash)}`,
);
say(`  Vault still holds ${xlm(await xlmBalance(vaultId))}`);

step("Open the lights. Two of three are enough, but not everyone agreed, so it waits");
const lightsOpened = await (
  await reader.open({ question: lights, answers: await readFromChain(lights) })
).signAndSend();
say(
  `  ${describe(lightsOpened.result.unwrap())}  ${txLink(lightsOpened.sendTransactionResponse!.hash)}`,
);
await tooSoon("Pay it before the wait is over", lights);
say("  Esi never heard of any lights");
await stop(lights, "Esi");

step("Open the invoice. All three match, so it pays");
const answers = await readFromChain(invoice);
const changed = answers.map((answer, i) => (i === 0 ? raise(answer) : answer));
await refused("Open it with Ama's amount changed", invoice, changed);
await refused("Leave Esi's answer out in the first ten minutes", invoice, answers.slice(0, 2));

// Two people open it at the same moment, each hoping it pays twice.
const acmeBefore = await xlmBalance(acme.publicKey());
const attempts = await Promise.all(
  [helper, landlord].map(async (sender) => {
    const tx = await vaultAs(sender).open({ question: invoice, answers });
    await tx.sign();
    return tx.signed!;
  }),
);
const results = await Promise.all(
  attempts.map(async (tx) => {
    const { hash } = await server.sendTransaction(tx);
    return { hash, status: (await server.pollTransaction(hash, { attempts: 60 })).status };
  }),
);
results.sort((a, b) => Number(b.status === "SUCCESS") - Number(a.status === "SUCCESS"));
for (const { hash, status } of results) {
  say(`  ${status === "SUCCESS" ? "Paid once       " : "Second try fails"}  ${txLink(hash)}`);
}
const received = (await xlmBalance(acme.publicKey())) - acmeBefore;
say(`  Acme received ${xlm(received)}. The vault holds ${xlm(await xlmBalance(vaultId))}`);

step("The repairs can't be decided without Kofi's answer, and nobody else can read it");
const readable = await readFromChain(repairs, ["Kofi"]);
await refused("Decide without it", repairs, readable);
// Otherwise one signer could call off a payment that everyone agreed on.
await stop(repairs, "Esi", "Give up on it in the first ten minutes");
say("  Waiting until ten minutes have passed");
await waitForLedger(opensAt + HEAD_START);
await refused("Decide without it now", repairs, readable);

step("The team would like to ask again, so Esi stops this one first");
await stop(repairs, "Esi");
await refused("Kofi opens it after all, with every answer", repairs, repairAnswers);

step("Check the result");
const paid = (await reader.question({ question: invoice })).result.unwrap();
expect(results.filter((r) => r.status === "SUCCESS").length === 1, "exactly one opening worked");
expect(received === honest.amount, "Acme received exactly the agreed amount, once");
expect(
  (await xlmBalance(acme.publicKey())) - acmeBefore === received,
  "and nothing for the repairs or the lights",
);
expect((await xlmBalance(vaultId)) === 1_000n * UNIT, "the vault holds exactly what is left");
expect(paid.status.tag === "Done", "the invoice is recorded as paid");
expect(paid.answers.length === 3, "the record shows all three answers");
const ended = (await reader.question({ question: repairs })).result.unwrap();
expect(ended.status.tag === "Abandoned", "the repairs are recorded as given up on");
const halted = (await reader.question({ question: lights })).result.unwrap();
expect(halted.status.tag === "Stopped", "the lights are recorded as stopped");
say(`\nDone in ${Math.round((Date.now() - started) / 1000)} seconds.`);

function vaultAs(key: Keypair): VaultClient {
  return new VaultClient({ ...as(key), contractId: vaultId });
}

async function ask(who: Name, label: string): Promise<number> {
  const vault = vaultAs(people[who]);
  const tx = await vault.ask({
    signer: people[who].publicKey(),
    label,
    opens_at: BigInt(opensAt),
  });
  const sent = await tx.signAndSend();
  const id = sent.result.unwrap();
  say(`  ${who} asks question ${id}, "${label}"  ${txLink(sent.sendTransactionResponse!.hash)}`);
  return id;
}

async function seal(id: number, who: Name, payment: Payment, hidden = false) {
  const vault = vaultAs(people[who]);
  const question = (await vault.question({ question: id })).result.unwrap();
  const answer = await sealAnswer({
    vault: vaultId,
    settings,
    payees,
    question,
    signer: settings.signers.find((signer) => signer.name === who)!,
    action: { tag: "Pay", values: [payment] },
    // In the app, the signer's own wallet shows this sentence and signs it.
    sign: async (sentence) => ({ tag: "Ed25519", values: [people[who].signMessage(sentence)] }),
  });
  const { hash, signature } = answer;
  // The vault can't tell. It only stores the locked copy.
  const locked = hidden ? new Uint8Array(answer.locked.length).fill(120) : answer.locked;
  const signer = people[who].publicKey();
  const tx = await vault.seal({ question: id, signer, hash, signature, locked });
  const sent = await tx.signAndSend();
  sent.result.unwrap();
  say(`  ${who} signs "${answer.sentence}"`);
  say(`    sealed  ${txLink(sent.sendTransactionResponse!.hash)}`);
  return answer;
}

/**
 * Sends Ama's answer to another question, without her. Everything it needs is public. It has to be sent
 * to be refused, because a test run only notes that her approval would be needed.
 */
async function replay(id: number, { hash, signature, locked }: SealedAnswer): Promise<void> {
  const tx = await vaultAs(helper).seal({
    question: id,
    signer: ama.publicKey(),
    hash,
    signature,
    locked,
  });
  const built = tx.built!;
  built.sign(helper);
  const sent = await server.sendTransaction(built);
  const { status } = await server.pollTransaction(sent.hash, { attempts: 60 });
  expect(status === "FAILED", "the vault refuses it, because Ama's wallet didn't approve it");
  say(`    refused ${txLink(sent.hash)}`);
}

/** Gives up on a question. If `trick` says what is wrong with that, the vault must refuse. */
async function stop(question: number, who: Name, trick?: string): Promise<void> {
  const tx = await vaultAs(people[who]).stop({ signer: people[who].publicKey(), question });
  if (trick) return tellRefusal(trick, tx.result);
  const sent = await tx.signAndSend();
  sent.result.unwrap();
  say(`  ${who} stops question ${question}  ${txLink(sent.sendTransactionResponse!.hash)}`);
}

/** Reads the sealed answers back using only public information, as any stranger could. */
async function readFromChain(id: number, hidden: Name[] = []): Promise<Answer[]> {
  const question = (await reader.question({ question: id })).result.unwrap();
  const seals = new Map<string, Seal>();
  for (const { wallet } of settings.signers) {
    const found = (await reader.sealed({ question: id, signer: wallet })).result;
    if (found) seals.set(wallet, found);
  }
  const opened = await openAnswers({
    vault: vaultId,
    settings,
    payees,
    question,
    seals,
  });
  const locked = hidden.map((name) => people[name].publicKey());
  expect(
    String(opened.unusable) === String(locked),
    `every sealed answer opened with drand's public key${hidden.map((name) => `, except ${name}'s`).join("")}`,
  );
  return opened.answers;
}

/** Asks the network to try a call that must be refused. Refused calls are never sent. */
async function refused(what: string, question: number, answers: Answer[]): Promise<void> {
  tellRefusal(what, (await reader.open({ question, answers })).result);
}

async function tooSoon(what: string, question: number): Promise<void> {
  tellRefusal(what, (await reader.run({ question })).result);
}

function tellRefusal(
  what: string,
  result: { isErr(): boolean; unwrapErr(): { message: string } },
): void {
  expect(result.isErr(), `${what}: refused`);
  say(`    ${result.unwrapErr().message.replace("\n", " ")}`);
}

function raise(answer: Answer): Answer {
  if (answer.action.tag !== "Pay") return answer;
  const [payment] = answer.action.values;
  return {
    ...answer,
    action: { tag: "Pay", values: [{ ...payment, amount: payment.amount + 1n }] },
  };
}

function describe(status: { tag: string }): string {
  if (status.tag === "NoMatch") return "No match, nothing paid";
  return status.tag === "Waiting" ? "Waiting, nothing paid yet" : status.tag;
}
