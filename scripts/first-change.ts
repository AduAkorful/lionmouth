/**
 * Changes a vault on Stellar's public test network: its signers let it pay someone new, and take a
 * stolen key's place away while the thief does all they can to keep it.
 *
 * Every account is new and holds free test money. Their keys are never saved or printed.
 */
import {
  accountKey,
  type Action,
  type Answer,
  openAnswers,
  type Seal,
  sealAnswer,
  VaultClient,
} from "@lionmouth/shared";
import type { Keypair } from "@stellar/stellar-sdk";

import { expect, say, step, xlm } from "./report.ts";
import {
  as,
  contractLink,
  createVault,
  newAccount,
  sendXlm,
  txLink,
  upload,
  waitForLedger,
  xlmBalance,
} from "./testnet.ts";

const UNIT = 10_000_000n;
/** Long enough to ask two questions and seal six answers before sealing closes. */
const NOTICE = 120;
/** The shortest a vault can wait. A real one would wait a day or longer. */
const WAIT = 60;

const started = Date.now();
say("Changing a vault on Stellar testnet. This takes about ten minutes.");

// Someone stole Esi's key, so whatever "Esi" does here, the thief does. The helper only pays fees.
const [ama, kofi, esi, yaw, helper, acme, kwik, thief] = await Promise.all([
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
]);
const people = { Ama: ama, Kofi: kofi, Esi: esi, Yaw: yaw };
type Name = keyof typeof people;

/** One wallet can only have one transaction on its way at a time. */
const busy: Record<Name, Promise<unknown>> = {
  Ama: Promise.resolve(),
  Kofi: Promise.resolve(),
  Esi: Promise.resolve(),
  Yaw: Promise.resolve(),
};

step("Create a vault that can only pay Acme");
const code = await upload("vault");
const { vault: vaultId, hash: creation } = await createVault(helper, code.wasmHash, {
  signers: { Ama: ama, Kofi: kofi, Esi: esi },
  payees: { Acme: acme },
  wait: BigInt(WAIT),
});
say(`  Vault    ${contractLink(vaultId)}`);
say(`  Created  ${txLink(creation)}`);
say(`  Code     ${code.wasmHash}`);
say(`  Funded   ${txLink(await sendXlm(helper, vaultId, 1_000n * UNIT))}`);
const reader = vaultAs(helper);

const kwikPrint: Action = {
  tag: "Change",
  values: [{ tag: "AddPayee", values: [{ name: "Kwik Print", wallet: kwik.publicKey() }] }],
};
const yawForEsi: Action = {
  tag: "Change",
  values: [
    {
      tag: "ReplaceSigner",
      values: ["Esi", { name: "Yaw", wallet: yaw.publicKey(), key: accountKey(yaw.publicKey()) }],
    },
  ],
};

step("Ask for two changes. Neither says an address");
let opensAt = inSeconds(NOTICE);
const add = await ask("Ama", "Add Kwik Print", opensAt);
const replace = await ask("Kofi", "Replace Esi", opensAt);

step("Each signer writes the change down, with the address they got from Kwik Print themselves");
await Promise.all([
  seal(add, "Ama", kwikPrint),
  seal(add, "Kofi", kwikPrint),
  seal(add, "Esi", kwikPrint),
  seal(replace, "Ama", yawForEsi),
  seal(replace, "Kofi", yawForEsi),
]);
await waitForLedger(opensAt);

step("Open the first. All three wrote the same, and it still waits");
const until = await open(add);
refused("Make the change before the wait is over", (await reader.run({ question: add })).result);

step("Open the second. The thief sees that they are losing Esi's place, and stops it");
await open(replace);
await stop(replace, "Esi");

step("Once the wait is over, the vault can pay Kwik Print");
await waitForLedger(until);
await run(add);
const payees = (await reader.payees()).result;
expect(
  payees.some(({ name, wallet }) => name === "Kwik Print" && wallet === kwik.publicKey()),
  "Kwik Print is on the list, at the address that all three wrote",
);

step(
  "Ama and Kofi ask again. The thief asks for money, and for another account behind a known name",
);
opensAt = inSeconds(NOTICE);
const again = await ask("Ama", "Replace Esi after all", opensAt);
const refund = await ask("Esi", "A refund", inSeconds(3_600));
const swap = await ask("Esi", "Add Kwik Print 2", opensAt);
await Promise.all([seal(again, "Ama", yawForEsi), seal(again, "Kofi", yawForEsi)]);
const moved: Action = {
  tag: "Change",
  values: [{ tag: "AddPayee", values: [{ name: "Kwik Print", wallet: thief.publicKey() }] }],
};
await seal(swap, "Esi", moved).then(
  () => expect(false, "nobody can even write down another address for a known name"),
  (error: Error) => {
    expect(true, "nobody can even write down another address for a known name");
    say(`    ${error.message}`);
  },
);
await waitForLedger(opensAt);

step("Open it. The thief can't stop it a second time");
const last = await open(again);
refused(
  "Stop it again with Esi's key",
  (await vaultAs(esi).stop({ signer: esi.publicKey(), question: again })).result,
);
await waitForLedger(last);
await run(again);
const signers = (await reader.settings()).result.signers.map(({ name }) => name);
expect(signers.join() === "Ama,Kofi,Yaw", "the signers are Ama, Kofi and Yaw");
expect((await statusOf(refund)) === "CalledOff", "what the thief had asked for is called off");
refused(
  "Ask for something with the stolen key",
  (
    await vaultAs(esi).ask({
      signer: esi.publicKey(),
      label: "Rent",
      opens_at: BigInt(inSeconds(300)),
    })
  ).result,
);

step("Pay Kwik Print, with Yaw as a signer");
opensAt = inSeconds(NOTICE);
const invoice = await ask("Yaw", "Invoice 7", opensAt);
const pay: Action = {
  tag: "Pay",
  values: [{ payee: "Kwik Print", asset: "XLM", amount: 250n * UNIT }],
};
const before = await xlmBalance(kwik.publicKey());
await Promise.all((["Ama", "Kofi", "Yaw"] as const).map((who) => seal(invoice, who, pay)));
await waitForLedger(opensAt);
await open(invoice);

step("Check the result");
const received = (await xlmBalance(kwik.publicKey())) - before;
expect(received === 250n * UNIT, `Kwik Print received ${xlm(received)}`);
expect((await xlmBalance(vaultId)) === 750n * UNIT, "the vault holds the rest");
expect((await statusOf(add)) === "Done", "the new payee is on record, with all three answers");
expect((await statusOf(replace)) === "Stopped", "and so is what the thief stopped");
say(`\nDone in ${Math.round((Date.now() - started) / 1000)} seconds.`);

function vaultAs(key: Keypair): VaultClient {
  return new VaultClient({ ...as(key), contractId: vaultId });
}

function inSeconds(seconds: number): number {
  return Math.floor(Date.now() / 1000) + seconds;
}

async function statusOf(id: number): Promise<string> {
  return (await reader.question({ question: id })).result.unwrap().status.tag;
}

async function ask(who: Name, label: string, at: number): Promise<number> {
  const signer = people[who].publicKey();
  const tx = await vaultAs(people[who]).ask({ signer, label, opens_at: BigInt(at) });
  const sent = await tx.signAndSend();
  const id = sent.result.unwrap();
  say(`  ${who} asks question ${id}, "${label}"  ${txLink(sent.sendTransactionResponse!.hash)}`);
  return id;
}

/** What the vault says about itself now, which its signers may just have changed. */
async function terms(id: number) {
  const [settings, payees, question] = await Promise.all([
    reader.settings(),
    reader.payees(),
    reader.question({ question: id }),
  ]);
  return {
    vault: vaultId,
    settings: settings.result,
    payees: payees.result,
    question: question.result.unwrap(),
  };
}

function seal(id: number, who: Name, action: Action): Promise<void> {
  const done = busy[who].then(async () => {
    const now = await terms(id);
    const signer = people[who].publicKey();
    const { sentence, hash, signature, locked } = await sealAnswer({
      ...now,
      signer: now.settings.signers.find(({ wallet }) => wallet === signer)!,
      action,
      sign: async (sentence) => ({
        tag: "Ed25519",
        values: [people[who].signMessage(sentence)],
      }),
    });
    const tx = await vaultAs(people[who]).seal({ question: id, signer, hash, signature, locked });
    const sent = await tx.signAndSend();
    sent.result.unwrap();
    say(`  ${who} signs "${sentence}"`);
    say(`    sealed  ${txLink(sent.sendTransactionResponse!.hash)}`);
  });
  busy[who] = done.catch(() => {});
  return done;
}

/** Reads the sealed answers using only public information, as any stranger could. */
async function unlock(id: number): Promise<Answer[]> {
  const now = await terms(id);
  const seals = new Map<string, Seal>();
  for (const { wallet } of now.settings.signers) {
    const found = (await reader.sealed({ question: id, signer: wallet })).result;
    if (found) seals.set(wallet, found);
  }
  const opened = await openAnswers({ ...now, seals });
  expect(opened.unusable.length === 0, "every sealed answer opened with drand's public key");
  return opened.answers;
}

/** Opens a question, and says when it can be run. That is 0 if it is settled already. */
async function open(id: number): Promise<number> {
  const tx = await reader.open({ question: id, answers: await unlock(id) });
  const sent = await tx.signAndSend();
  const status = sent.result.unwrap();
  const says = status.tag === "Waiting" ? "Waiting, nothing has happened yet" : status.tag;
  say(`  ${says}  ${txLink(sent.sendTransactionResponse!.hash)}`);
  return status.tag === "Waiting" ? Number(status.values[1]) : 0;
}

async function run(id: number): Promise<void> {
  const sent = await (await reader.run({ question: id })).signAndSend();
  say(`  ${sent.result.unwrap().tag}  ${txLink(sent.sendTransactionResponse!.hash)}`);
}

async function stop(question: number, who: Name): Promise<void> {
  const tx = await vaultAs(people[who]).stop({ signer: people[who].publicKey(), question });
  const sent = await tx.signAndSend();
  sent.result.unwrap();
  say(`  ${who} stops question ${question}  ${txLink(sent.sendTransactionResponse!.hash)}`);
}

/** Refused calls are never sent: a test run on the network is enough to see it. */
function refused(
  what: string,
  result: { isErr(): boolean; unwrapErr(): { message: string } },
): void {
  expect(result.isErr(), `${what}: refused`);
  say(`    ${result.unwrapErr().message.replace("\n", " ")}`);
}
