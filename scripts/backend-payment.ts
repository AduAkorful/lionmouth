/**
 * Sets up a vault on Stellar's test network and uses it, all through the backend. One of its signers
 * answers with a quantum-safe key as well. Six payments end in different ways: one goes out at once because
 * every signer agreed, one after its wait, one is stopped by a signer who disagreed, and one by a
 * signer who hadn't answered at all. One goes on without an answer that a signer hid, and one can't,
 * so a signer gives up on it. The signers also agree on a call to a contract. Halfway, the backend is
 * killed without warning and started again, and at the end its database is deleted.
 *
 * Every account is new and holds free test money. Their keys are never saved or printed.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  type Action,
  type CallReply,
  type CallRequest,
  type ErrorReply,
  type JoinRequest,
  type QuestionView,
  KEY_SENTENCE,
  quantumSafeKey,
  sealAnswer,
  type SetupReply,
  type SetupTerms,
  type SetupView,
  signedByBoth,
  VaultClient,
  type VaultView,
  type WalletView,
  writeJoin,
} from "@lionmouth/shared";
import { Address, Asset, BASE_FEE, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";

import { type Backend, killBackend, startBackend } from "./backend.ts";
import { expect, say, step, xlm } from "./report.ts";
import {
  as,
  contractLink,
  createPool,
  createVault,
  NETWORK,
  newAccount,
  read,
  signXlm,
  server,
  txLink,
  upload,
  waitForLedger,
  xlmBalance,
} from "./testnet.ts";

const UNIT = 10_000_000n;
const NOTICE = 90;
/** Long enough to ask three questions and answer them before the first one opens. */
const LONG_NOTICE = 180;
/** The shortest wait a vault can have. */
const WAIT = 60;
/** For this long, the vault settles nothing while a sealed answer is left out. */
const HEAD_START = 600;

const started = Date.now();
say("A vault from start to finish through Lionmouth's backend, on Stellar testnet.");
say("This takes about a quarter of an hour.");

const [ama, kofi, esi, helper, acme] = await Promise.all([
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
]);
const people = { Ama: ama, Kofi: kofi, Esi: esi };
type Name = keyof typeof people;
const NAMES = ["Ama", "Kofi", "Esi"] as const;
/** Esi's own account makes this key, and the vault wants the signatures of both. */
const quantum = quantumSafeKey(esi.signMessage(KEY_SENTENCE));

const folder = await mkdtemp(join(tmpdir(), "lionmouth-"));
const database = join(folder, "copy.db");
const running: { backend?: Backend } = {};
try {
  await run();
} finally {
  running.backend?.process.kill("SIGKILL");
  await rm(folder, { recursive: true });
}

async function run(): Promise<void> {
  step("Start the backend");
  const code = await upload("vault");
  say(`  Vault code ${code.wasmHash}`);
  await start(code.wasmHash);
  const balances = () => Promise.all(Object.values(people).map((p) => xlmBalance(p.publicKey())));
  const before = await balances();

  const { pool } = await createPool(helper);
  const vault = await setUp(pool);
  say(`  Vault    ${contractLink(vault)}`);

  step("The helper adds 1,000 XLM. The backend sends it and pays the fee");
  const money = await xlmBalance(helper.publicKey());
  const added = await call(vault, {
    transaction: await signXlm(helper, vault, 1_000n * UNIT),
  });
  say(`  Added    ${txLink(added.transaction!)}`);
  const xlmHeld = added.vault.assets.find(({ code }) => code === "XLM")?.balance;
  expect(xlmHeld === String(1_000n * UNIT), "the reply already says that the vault holds it");
  expect(
    money - (await xlmBalance(helper.publicKey())) === 1_000n * UNIT,
    "it cost the helper exactly 1,000 XLM",
  );

  step("Ama signs a question. The backend sends it and pays the fee");
  const first = await ask(vault, "Ama", "Invoice 1042");
  const calls = `/vaults/${vault}/calls`;
  await refused("POST", calls, "NotAuthorised", await forge(vault, first.id));

  step("Everyone signs and seals an answer at the same moment");
  const other = await answer(vault, first.id, "Esi", pay(1n));
  const [sealed] = await seal(vault, first.id, { Ama: 250n, Kofi: 250n, Esi: 250n });
  const again = await call(vault, sealed!.request);
  expect(
    again.transaction === sealed!.transaction,
    "sending the same signed answer twice counts as a success, and only once",
  );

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
  await refused("POST", calls, "NotAllowed", { transaction: theft.toXdr() });
  await refused("POST", calls, "NotAllowed", {
    transaction: await signXlm(ama, kofi.publicKey(), UNIT),
  });
  await refused("POST", calls, "AlreadySealed", other);

  step("Kill the backend, and start it again after the answers should have opened");
  const untouched = await see(vault, first.id, () => true);
  expect(untouched.status === "asked", "nothing has been opened yet");
  await killBackend(running.backend!);
  say("  Killed");
  await waitForLedger(first.opensAt);
  await start(code.wasmHash);
  const paid = await follow(vault, first.id, "done");
  expect(paid.answers.length === 3, "it opened all three answers by itself");
  expect((await xlmBalance(vault)) === 750n * UNIT, "250 XLM left the vault, once");

  step("Another question. Esi hides her answer: its locked copy is noise");
  const hidden = await ask(vault, "Kofi", "Studio repairs");
  await seal(vault, hidden.id, { Ama: 50n, Kofi: 50n, Esi: 50n }, "Esi");

  step("And another. This time the other two disagree, so everything hangs on Esi's answer");
  const stuck = await ask(vault, "Ama", "New chairs");
  await seal(vault, stuck.id, { Ama: 40n, Kofi: 41n, Esi: 40n }, "Esi");

  step('Show it a vault that calls XLM "USDC"');
  const { vault: fake } = await createVault(helper, code.wasmHash, {
    signers: people,
    payees: { Acme: acme },
    code: "USDC",
  });
  say(`  Vault    ${contractLink(fake)}`);
  await refused("GET", `/vaults/${fake}`, "NotAVault");
  await refused("POST", `/vaults/${fake}/calls`, "NotAVault", other);

  step("Once the answers open, everyone can see what Esi's hidden ones hold up");
  for (const { id, label } of [hidden, stuck]) {
    const { problem } = await see(vault, id, ({ problem }) => problem !== null);
    expect(problem!.startsWith("Esi's answer"), `it tells everyone about "${label}": ${problem}`);
  }

  step("Four that open together. All three make the same call. Esi differs on two, and skips one");
  const together = inSeconds(LONG_NOTICE);
  const fee = await ask(vault, "Ama", "The fee for January", together);
  await sealAll(vault, fee.id, { Ama: setFee(vault), Kofi: setFee(vault), Esi: setFee(vault) });
  const rent = await ask(vault, "Kofi", "December rent", together);
  await seal(vault, rent.id, { Ama: 100n, Kofi: 100n, Esi: 90n });
  const printer = await ask(vault, "Ama", "New printer", together);
  await seal(vault, printer.id, { Ama: 200n, Kofi: 200n });
  const tablet = await ask(vault, "Kofi", "Drawing tablet", together);
  await seal(vault, tablet.id, { Ama: 30n, Kofi: 30n, Esi: 3n });
  const made = await follow(vault, fee.id, "done", "called");
  expect(made.action?.kind === "call", "all three wrote the same call, so the vault made it");
  expect(
    (await read(pool, "fee", [new Address(vault).toScVal()])) === 200,
    "the pool's fee is 200",
  );
  await follow(vault, rent.id, "waiting");
  await follow(vault, printer.id, "waiting");
  await follow(vault, tablet.id, "waiting");
  expect(
    (await xlmBalance(vault)) === 750n * UNIT,
    "on the other three not everyone agrees, so they wait",
  );
  const [listed] = (await get<WalletView>(`/wallets/${esi.publicKey()}/vaults`)).vaults;
  expect(listed?.waiting === 3, "Esi's list of vaults says that she can stop three payments");

  step("Esi stops the one she never answered, and one she disagreed with");
  for (const { id } of [printer, tablet]) {
    await call(vault, await signStop(vault, "Esi", id));
    const stopped = await follow(vault, id, "stopped");
    expect(stopped.stoppedBy === esi.publicKey(), "everyone can see who stopped it");
  }

  step("Nobody stops the rent, so the backend pays it once its wait is over");
  await follow(vault, rent.id, "done");
  expect((await xlmBalance(vault)) === 650n * UNIT, "100 XLM left the vault, once");
  // Long enough for the job to try, if it were going to.
  await waitForLedger(together + 2 * WAIT);
  expect((await xlmBalance(vault)) === 650n * UNIT, "the stopped payments never go out");

  step("Ten minutes after its opening time, the hidden answer no longer holds up the others");
  await waitForLedger(hidden.opensAt + HEAD_START - 60);
  const waiting = await follow(vault, hidden.id, "waiting");
  const headStart = waiting.waitsUntil! - WAIT - hidden.opensAt;
  expect(headStart >= HEAD_START, `it began to wait ${headStart} seconds after the opening time`);
  expect(waiting.answers.length === 2, "everyone can see that one answer is missing");
  const warned = await see(vault, hidden.id, ({ problem }) => problem !== null);
  say(`  It tells everyone: ${warned.problem}`);

  step("The one that hangs on it still can't be decided, so Kofi gives up on it");
  await waitForLedger(stuck.opensAt + HEAD_START);
  await call(vault, await signStop(vault, "Kofi", stuck.id));
  const ended = await follow(vault, stuck.id, "stopped");
  expect(ended.stoppedBy === kofi.publicKey(), "everyone can see who gave up on it");
  expect(ended.action === null && ended.problem === null, "and that nothing was decided");
  await follow(vault, hidden.id, "done");
  expect(
    (await xlmBalance(vault)) === 600n * UNIT,
    "50 XLM left the vault for the other one, once",
  );
  const last = await get<VaultView>(`/vaults/${vault}`);
  const after = await balances();
  expect(String(before) === String(after), "the signers paid no fees at all");

  step("Delete its database");
  await killBackend(running.backend!);
  await rm(database);
  await start(code.wasmHash);
  const events = ({ questions }: VaultView) => questions.flatMap(({ history }) => history).length;
  const rebuilt = await watch(vault, (view) => events(view) === events(last));
  expect(
    JSON.stringify(rebuilt) === JSON.stringify(last),
    "it rebuilt exactly the same history from Stellar",
  );
  const { vaults } = await get<WalletView>(`/wallets/${esi.publicKey()}/vaults`);
  expect(vaults[0]?.id === vault, "Esi still finds the vault, because she has used it");
  say(`\nThe vault holds ${xlm(await xlmBalance(vault))}.`);
  say(`Done in ${Math.round((Date.now() - started) / 1000)} seconds.`);
}

/** Agrees on a vault the way three people with a link would, and creates it. */
async function setUp(pool: string): Promise<string> {
  step("Ama proposes a vault, and each signer signs its terms. Esi has a quantum-safe key");
  const terms: SetupTerms = {
    name: "Studio money",
    signers: NAMES.map((name) => ({ name, wallet: null })),
    needed: 2,
    wait: WAIT,
    assets: ["XLM", "USDC"],
    payees: [
      { name: "Osu Landlord", wallet: helper.publicKey() },
      { name: "Acme", wallet: acme.publicKey() },
    ],
    contracts: [{ name: "Pool", address: pool }],
  };
  const { setup, ownerCode } = await send<SetupReply>("POST", "/setups", { terms });
  const path = `/setups/${setup.id}`;
  const joining = (seat: number, name: Name): JoinRequest => {
    const own = name === "Esi" ? hex(quantum.fingerprint) : null;
    const words = writeJoin(setup.id, terms, seat, own);
    return {
      seat,
      wallet: people[name].publicKey(),
      signature: hex(people[name].signMessage(words)),
      quantumSafe:
        own === null ? null : { key: hex(quantum.publicKey), signature: hex(quantum.sign(words)) },
    };
  };
  await send<SetupView>("POST", `${path}/seats`, joining(0, "Ama"));
  await refused("POST", `${path}/seats`, "SeatTaken", joining(0, "Kofi"));
  await refused("POST", `${path}/seats`, "WrongSignature", { ...joining(0, "Kofi"), seat: 1 });
  await send<SetupView>("POST", `${path}/seats`, joining(1, "Kofi"));
  await refused("POST", `${path}/vault`, "NotEveryone", undefined, ownerCode);
  await send<SetupView>("POST", `${path}/seats`, joining(2, "Esi"));
  await refused("POST", `${path}/vault`, "NotYours", undefined, "0".repeat(64));

  step("Ama creates the vault, and asks for it twice at the same moment");
  const create = () => send<SetupView>("POST", `${path}/vault`, undefined, ownerCode);
  const [one, two] = await Promise.all([create(), create()]);
  const vault = one.vault!;
  expect(two.vault === vault, "there is one vault");
  await refused("DELETE", path, "AlreadyCreated", undefined, ownerCode);
  for (const name of NAMES) {
    const { vaults } = await get<WalletView>(`/wallets/${people[name].publicKey()}/vaults`);
    expect(vaults.length === 1 && vaults[0]!.id === vault, `${name} finds it by wallet alone`);
  }
  return vault;
}

/** Asks a question, and waits until everyone can see it. */
async function ask(
  vault: string,
  who: Name,
  label: string,
  opensAt = inSeconds(NOTICE),
): Promise<QuestionView> {
  const client = new VaultClient({ ...as(people[who]), contractId: vault });
  const question = await client.ask({
    signer: people[who].publicKey(),
    label,
    opens_at: BigInt(opensAt),
  });
  await question.sign();
  const asked = await call(vault, { transaction: question.signed!.toXdr() });
  say(`  Asked    ${txLink(asked.transaction!)}`);
  return asked.vault.questions[0]!;
}

function inSeconds(seconds: number): number {
  return Math.floor(Date.now() / 1000) + seconds;
}

/** A payment to Acme, in whole XLM. */
function pay(amount: bigint): Action {
  return { tag: "Pay", values: [{ payee: "Acme", asset: "XLM", amount: amount * UNIT }] };
}

/** Sets the fee of the vault's own pool to 2%. */
function setFee(vault: string): Action {
  const args = xdr.ScVal.scvVec([new Address(vault).toScVal(), xdr.ScVal.scvU32(200)]).toXDR();
  const names = ["owner", "bps"];
  return {
    tag: "Call",
    values: [{ contract: "Pool", function: "set_fee", names, args, money: [] }],
  };
}

/** They all answer with a payment to Acme. The amounts are in whole XLM. */
function seal(
  vault: string,
  id: number,
  amounts: Partial<Record<Name, bigint>>,
  hiding: Name | null = null,
) {
  const actions = Object.entries(amounts).map(([name, amount]) => [name, pay(amount)]);
  return sealAll(vault, id, Object.fromEntries(actions) as Partial<Record<Name, Action>>, hiding);
}

/** They all answer at the same moment. */
async function sealAll(
  vault: string,
  id: number,
  actions: Partial<Record<Name, Action>>,
  hiding: Name | null = null,
): Promise<{ request: CallRequest; transaction: string }[]> {
  const requests = await Promise.all(
    (Object.entries(actions) as [Name, Action][]).map(([name, action]) =>
      answer(vault, id, name, action, name === hiding),
    ),
  );
  return Promise.all(
    requests.map(async (request) => {
      const transaction = (await call(vault, request)).transaction!;
      say(`  Sealed   ${txLink(transaction)}`);
      return { request, transaction };
    }),
  );
}

/** Seals an answer, and signs the transaction that brings it to the vault. */
async function answer(
  vault: string,
  id: number,
  who: Name,
  action: Action,
  hidden = false,
): Promise<CallRequest> {
  const client = new VaultClient({ ...as(people[who]), contractId: vault });
  const tx = await client.seal(await prepare(vault, id, who, action, hidden));
  await tx.sign();
  return { transaction: tx.signed!.toXdr() };
}

async function signStop(vault: string, who: Name, question: number): Promise<CallRequest> {
  const client = new VaultClient({ ...as(people[who]), contractId: vault });
  const tx = await client.stop({ signer: people[who].publicKey(), question });
  await tx.sign();
  return { transaction: tx.signed!.toXdr() };
}

/** Kofi signs an answer in Esi's name. `sign` would refuse to, so he does it by hand. */
async function forge(vault: string, id: number): Promise<CallRequest> {
  const client = new VaultClient({ ...as(kofi), contractId: vault });
  const tx = await client.seal(await prepare(vault, id, "Esi", pay(1n)));
  tx.built!.sign(kofi);
  return { transaction: tx.built!.toXdr() };
}

async function prepare(vault: string, id: number, who: Name, action: Action, hidden = false) {
  const client = new VaultClient({ ...NETWORK, contractId: vault });
  const settings = (await client.settings()).result;
  const payees = (await client.payees()).result;
  const question = (await client.question({ question: id })).result.unwrap();
  const { hash, signature, locked } = await sealAnswer({
    vault,
    settings,
    payees,
    question,
    signer: settings.signers.find((signer) => signer.name === who)!,
    action,
    sign: async (sentence) => {
      const ordinary = people[who].signMessage(sentence);
      return who === "Esi"
        ? signedByBoth(ordinary, quantum, sentence)
        : { tag: "Ed25519", values: [ordinary] };
    },
  });
  return {
    question: id,
    signer: people[who].publicKey(),
    hash,
    signature,
    locked: hidden ? new Uint8Array(locked.length).fill(120) : locked,
  };
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function request(method: string, path: string, body?: unknown, ownerCode?: string) {
  return fetch(`${running.backend!.origin}/api${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(ownerCode && { Authorization: `Bearer ${ownerCode}` }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

async function send<T>(method: string, path: string, body?: unknown, code?: string): Promise<T> {
  const reply = await request(method, path, body, code);
  if (!reply.ok) throw new Error(`The backend refused: ${await reply.text()}`);
  return (await reply.json()) as T;
}

function get<T>(path: string): Promise<T> {
  return send<T>("GET", path);
}

function call(vault: string, body: CallRequest): Promise<CallReply> {
  return send<CallReply>("POST", `/vaults/${vault}/calls`, body);
}

async function refused(
  method: string,
  path: string,
  code: string,
  body?: unknown,
  ownerCode?: string,
): Promise<void> {
  const reply = await request(method, path, body, ownerCode);
  const { error } = (await reply.json()) as Partial<ErrorReply>;
  expect(error?.code === code, `refused: ${error?.message}`);
}

/** Waits until a question stands as expected, and prints the transaction that proves it. */
async function follow(
  vault: string,
  id: number,
  status: "waiting" | "done" | "stopped",
  /** What the vault's own record calls it. */
  kind = status === "done" ? "paid" : status,
): Promise<QuestionView> {
  const find = (view: VaultView) => {
    const question = view.questions.find((question) => question.id === id);
    // The status is known a few seconds before the transaction that proves it.
    const proof = question?.history.find((step) => step.kind === kind);
    return question?.status === status && proof ? { question, proof } : null;
  };
  const { question, proof } = find(await watch(vault, (view) => find(view) !== null))!;
  const label = `${kind[0]!.toUpperCase()}${kind.slice(1)}`;
  say(`  ${label.padEnd(8)} ${txLink(proof.transaction)}`);
  return question;
}

/** Waits until a question looks as expected. */
async function see(
  vault: string,
  id: number,
  looks: (question: QuestionView) => boolean,
): Promise<QuestionView> {
  const find = ({ questions }: VaultView) => questions.find((question) => question.id === id)!;
  return find(await watch(vault, (view) => looks(find(view))));
}

/** Listens to the live updates, as an open page would, until the vault looks as expected. */
async function watch(vault: string, done: (view: VaultView) => boolean): Promise<VaultView> {
  const signal = AbortSignal.timeout((LONG_NOTICE + WAIT + 60) * 1_000);
  const reply = await fetch(`${running.backend!.origin}/api/vaults/${vault}/live`, { signal });
  let text = "";
  for await (const chunk of reply.body!.pipeThrough(new TextDecoderStream())) {
    text += chunk;
    const events = text.split("\n\n");
    text = events.pop() ?? "";
    for (const event of events) {
      const data = /^event: vault\ndata: (.*)$/m.exec(event)?.[1];
      const view = data && (JSON.parse(data) as VaultView);
      if (view && done(view)) return view;
    }
  }
  throw new Error("The live updates stopped.");
}

async function start(code: string): Promise<void> {
  running.backend = await startBackend({ database, code });
}
