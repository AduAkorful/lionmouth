/**
 * Runs Lionmouth on Stellar's public test network, from an empty vault to a finished payment.
 *
 * Every account is new and holds free test money. Their keys are never saved or printed.
 */
import type { Keypair } from "@stellar/stellar-sdk";

import {
  formatAmount,
  openAnswers,
  sealAnswer,
  VaultClient,
  type Answer,
  type Payment,
  type Seal,
} from "@lionmouth/shared";

import {
  contractLink,
  NETWORK,
  newAccount,
  sendXlm,
  server,
  txLink,
  uploadVault,
  waitForLedger,
  XLM,
  xlmBalance,
} from "./testnet.ts";

const UNIT = 10_000_000n;
/** Long enough to ask two questions and seal five answers before sealing closes. */
const NOTICE = 100;

const say = (text: string) => console.log(text);
const step = (title: string) => say(`\n${title}`);
const xlm = (units: bigint) => `${formatAmount(units, 7)} XLM`;

const started = Date.now();
say("Lionmouth on Stellar testnet. This takes about three minutes.");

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
const code = await uploadVault(helper);
const deployed = await VaultClient.deploy(
  {
    signers: Object.entries(people).map(([name, key]) => ({
      name,
      wallet: key.publicKey(),
      key: key.rawPublicKey(),
    })),
    rules: { needed: 2, wait: 3_600n },
    assets: [{ code: "XLM", token: XLM }],
    payees: [
      { name: "Acme", wallet: acme.publicKey() },
      { name: "Osu Landlord", wallet: landlord.publicKey() },
    ],
  },
  { ...as(helper), wasmHash: code.wasmHash, format: "hex" },
);
const creation = await deployed.signAndSend();
const vaultId = creation.result.options.contractId;
say(`  Vault    ${contractLink(vaultId)}`);
say(`  Created  ${txLink(creation.sendTransactionResponse!.hash)}`);
say(`  Code     ${code.wasmHash}`);
say(`  Uploaded ${txLink(code.hash)}`);
say(`  Funded   ${txLink(await sendXlm(helper, vaultId, 6_000n * UNIT))}`);

const reader = vaultAs(helper);
const settings = (await reader.settings()).result;
const payees = (await reader.payees()).result;

step("Ask two questions. Neither says who to pay or how much");
const opensAt = Math.floor(Date.now() / 1000) + NOTICE;
const invoice = await ask("Ama", "Invoice 1042");
const rent = await ask("Kofi", "December rent");

const honest: Payment = { payee: "Acme", asset: "XLM", amount: 5_000n * UNIT };
const correct: Payment = { payee: "Osu Landlord", asset: "XLM", amount: 800n * UNIT };
// A thief sent Ama a fake message saying the rent goes to Acme this month.
const fooled: Payment = { payee: "Acme", asset: "XLM", amount: 800n * UNIT };

step("Each signer seals an answer without seeing the others");
const sealed = await Promise.all([
  seal(invoice, "Ama", honest),
  seal(invoice, "Kofi", honest),
  seal(invoice, "Esi", honest),
]);
await Promise.all([seal(rent, "Ama", fooled), seal(rent, "Kofi", correct)]);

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

step("Open the invoice. All three match, so it pays");
const answers = await readFromChain(invoice);
const changed = answers.map((answer, i) => (i === 0 ? raise(answer) : answer));
await refused("Open it with Ama's amount changed", invoice, changed);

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

step("Check the result");
const paid = (await reader.question({ question: invoice })).result.unwrap();
expect(results.filter((r) => r.status === "SUCCESS").length === 1, "exactly one opening worked");
expect(received === honest.amount, "Acme received exactly the agreed amount, once");
expect((await xlmBalance(vaultId)) === 1_000n * UNIT, "the vault holds exactly what is left");
expect(paid.status.tag === "Paid", "the invoice is recorded as paid");
expect(paid.answers.length === 3, "the record shows all three answers");
say(`\nDone in ${Math.round((Date.now() - started) / 1000)} seconds.`);

function as(key: Keypair) {
  return { ...NETWORK, publicKey: key.publicKey(), signTransaction: key };
}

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

async function seal(id: number, who: Name, payment: Payment) {
  const vault = vaultAs(people[who]);
  const question = (await vault.question({ question: id })).result.unwrap();
  const answer = await sealAnswer({
    vault: vaultId,
    settings,
    question,
    signer: settings.signers.find((signer) => signer.name === who)!,
    payment,
    // In the app, the signer's own wallet shows this sentence and signs it.
    signMessage: async (sentence) => people[who].signMessage(sentence),
  });
  const { hash, signature, locked } = answer;
  const signer = people[who].publicKey();
  const tx = await vault.seal({ question: id, signer, hash, signature, locked });
  const sent = await tx.signAndSend();
  sent.result.unwrap();
  say(`  ${who} signs "${answer.sentence}"`);
  say(`    sealed  ${txLink(sent.sendTransactionResponse!.hash)}`);
  return answer;
}

/** Reads the sealed answers back using only public information, as any stranger could. */
async function readFromChain(id: number): Promise<Answer[]> {
  const question = (await reader.question({ question: id })).result.unwrap();
  const seals = new Map<string, Seal>();
  for (const { wallet } of settings.signers) {
    const found = (await reader.sealed({ question: id, signer: wallet })).result;
    if (found) seals.set(wallet, found);
  }
  const opened = await openAnswers({ vault: vaultId, settings, payees, question, seals });
  expect(opened.unusable.length === 0, "every sealed answer opened with drand's public key");
  return opened.answers;
}

/** Asks the network to try a call that must be refused. Refused calls are never sent. */
async function refused(what: string, question: number, answers: Answer[]): Promise<void> {
  const { result } = await reader.open({ question, answers });
  expect(result.isErr(), `${what}: refused`);
  if (result.isErr()) say(`    "${result.unwrapErr().message}"`);
}

function raise(answer: Answer): Answer {
  const [payment] = answer.action.values;
  return {
    ...answer,
    action: { tag: "Pay", values: [{ ...payment, amount: payment.amount + 1n }] },
  };
}

function describe(status: { tag: string }): string {
  return status.tag === "NoMatch" ? "No match, nothing paid" : status.tag;
}

function expect(condition: boolean, what: string): void {
  if (!condition) throw new Error(`This should be true: ${what}`);
  say(`  ✓ ${what}`);
}
