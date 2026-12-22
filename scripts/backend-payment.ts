/**
 * Runs a payment on Stellar's test network through the backend. Halfway, the backend is killed
 * without warning and started again, and at the end its database is deleted.
 *
 * Every account is new and holds free test money. Their keys are never saved or printed.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  type CallReply,
  type CallRequest,
  type ErrorReply,
  sealAnswer,
  VaultClient,
  type VaultView,
} from "@lionmouth/shared";
import { Asset, BASE_FEE, Operation, TransactionBuilder } from "@stellar/stellar-sdk";

import { expect, say, step, xlm } from "./report.ts";
import {
  as,
  contractLink,
  createVault,
  NETWORK,
  newAccount,
  sendXlm,
  server,
  txLink,
  uploadVault,
  waitForLedger,
  xlmBalance,
} from "./testnet.ts";

const UNIT = 10_000_000n;
const NOTICE = 90;
const API = new URL("../apps/api/src/main.ts", import.meta.url).pathname;

const started = Date.now();
say("A payment through Lionmouth's backend, on Stellar testnet. This takes about three minutes.");

const [ama, kofi, esi, helper, acme] = await Promise.all([
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
]);
const people = { Ama: ama, Kofi: kofi, Esi: esi };
type Name = keyof typeof people;

const folder = await mkdtemp(join(tmpdir(), "lionmouth-"));
const running: { backend?: ChildProcess } = {};
let url = "";
try {
  await run();
} finally {
  running.backend?.kill("SIGKILL");
  await rm(folder, { recursive: true });
}

async function run(): Promise<void> {
  step("Create a vault and start the backend");
  const code = await uploadVault(helper);
  const { vault, hash } = await createVault(helper, code.wasmHash, people, { Acme: acme });
  await sendXlm(helper, vault, 1_000n * UNIT);
  say(`  Vault    ${contractLink(vault)}`);
  say(`  Created  ${txLink(hash)}`);
  await start(code.wasmHash);
  const balances = () => Promise.all(Object.values(people).map((p) => xlmBalance(p.publicKey())));
  const before = await balances();

  step("Ama signs a question. The backend sends it and pays the fee");
  const opensAt = Math.floor(Date.now() / 1000) + NOTICE;
  const client = new VaultClient({ ...as(ama), contractId: vault });
  const ask = await client.ask({
    signer: ama.publicKey(),
    label: "Invoice 1042",
    opens_at: BigInt(opensAt),
  });
  await ask.sign();
  const asked = await call(vault, { type: "transaction", transaction: ask.signed!.toXdr() });
  say(`  Asked    ${txLink(asked.transaction!)}`);

  step("Everyone seals an answer at the same moment");
  const requests = await Promise.all(
    (["Ama", "Kofi", "Esi"] as const).map((n) => answer(vault, n)),
  );
  const replies = await Promise.all(requests.map((request) => call(vault, request)));
  for (const reply of replies) say(`  Sealed   ${txLink(reply.transaction!)}`);
  const again = await call(vault, requests[0]!);
  expect(again.transaction === null, "sending the same answer twice changes nothing");

  step("Try to misuse the backend");
  const theft = new TransactionBuilder(await server.getAccount(ama.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(
      Operation.payment({ destination: kofi.publicKey(), asset: Asset.native(), amount: "1" }),
    )
    .setTimeout(60)
    .build();
  theft.sign(ama);
  await refused(vault, { type: "transaction", transaction: theft.toXdr() }, "NotAllowed");
  const forged = { ...requests[0]!, signer: esi.publicKey(), signature: "00".repeat(64) };
  await refused(vault, forged, "AlreadySealed");

  step("Kill the backend, and start it again after the answers should have opened");
  await kill();
  say("  Killed");
  await waitForLedger(opensAt);
  await start(code.wasmHash);
  const paid = await follow(vault, (view) => view.questions[0]?.status === "paid");
  const question = paid.questions[0]!;
  for (const { kind, transaction } of question.history) {
    if (kind === "paid") say(`  Paid     ${txLink(transaction)}`);
  }
  expect(question.answers.length === 3, "it opened all three answers by itself");
  expect((await xlmBalance(vault)) === 750n * UNIT, "250 XLM left the vault, once");
  const after = await balances();
  expect(String(before) === String(after), "the signers paid no fees at all");

  step("Delete its database");
  await kill();
  await rm(join(folder, "copy.db"));
  await start(code.wasmHash);
  const rebuilt = await follow(vault, (view) => view.questions[0]?.history.length === 5);
  expect(
    JSON.stringify(rebuilt) === JSON.stringify(paid),
    "it rebuilt exactly the same history from Stellar",
  );
  say(`\nThe vault holds ${xlm(await xlmBalance(vault))}.`);
  say(`Done in ${Math.round((Date.now() - started) / 1000)} seconds.`);
}

async function answer(vault: string, who: Name): Promise<CallRequest & { type: "seal" }> {
  const client = new VaultClient({ ...NETWORK, contractId: vault });
  const settings = (await client.settings()).result;
  const question = (await client.question({ question: 1 })).result.unwrap();
  const sealed = await sealAnswer({
    vault,
    settings,
    question,
    signer: settings.signers.find((signer) => signer.name === who)!,
    payment: { payee: "Acme", asset: "XLM", amount: 250n * UNIT },
    signMessage: async (sentence) => people[who].signMessage(sentence),
  });
  return {
    type: "seal",
    question: 1,
    signer: people[who].publicKey(),
    hash: Buffer.from(sealed.hash).toString("hex"),
    signature: Buffer.from(sealed.signature).toString("hex"),
    locked: new TextDecoder().decode(sealed.locked),
  };
}

async function post(vault: string, request: CallRequest): Promise<Response> {
  return fetch(`${url}/vaults/${vault}/calls`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}

async function call(vault: string, request: CallRequest): Promise<CallReply> {
  const reply = await post(vault, request);
  if (!reply.ok) throw new Error(`The backend refused: ${await reply.text()}`);
  return (await reply.json()) as CallReply;
}

async function refused(vault: string, request: CallRequest, code: string): Promise<void> {
  const reply = await post(vault, request);
  const { error } = (await reply.json()) as ErrorReply;
  expect(error?.code === code, `refused: ${error?.message}`);
}

/** Listens to the live updates, as an open page would, until the vault looks as expected. */
async function follow(vault: string, done: (view: VaultView) => boolean): Promise<VaultView> {
  const reply = await fetch(`${url}/vaults/${vault}/live`, { signal: AbortSignal.timeout(60_000) });
  let text = "";
  for await (const chunk of reply.body!.pipeThrough(new TextDecoderStream())) {
    text += chunk;
    const events = text.split("\n\n");
    text = events.pop() ?? "";
    for (const event of events) {
      const data = /^event: vault\ndata: (.*)$/m.exec(event)?.[1];
      const view = data && (JSON.parse(data) as VaultView);
      // The payment is known a few seconds before the transaction that proves it.
      if (view && done(view) && view.questions[0]?.history.length === 5) return view;
    }
  }
  throw new Error("The live updates stopped.");
}

async function start(wasmHash: string): Promise<void> {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", API], {
    env: { PORT: "0", DATABASE: join(folder, "copy.db"), VAULT_CODE: wasmHash },
    stdio: ["ignore", "pipe", "inherit"],
  });
  running.backend = child;
  let output = "";
  child.stdout!.setEncoding("utf8").on("data", (text: string) => {
    output += text;
    for (const line of text.trimEnd().split("\n")) say(`  backend | ${line}`);
  });
  for (let i = 0; i < 100; i += 1) {
    const found = /Listening on (\S+)/.exec(output)?.[1];
    if (found) {
      url = found;
      return;
    }
    await sleep(100);
  }
  throw new Error("The backend didn't start.");
}

async function kill(): Promise<void> {
  const child = running.backend!;
  const gone = once(child, "exit");
  child.kill("SIGKILL");
  await gone;
}
