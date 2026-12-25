/**
 * Runs a whole call on Stellar's public test network: three signers each write it down without seeing
 * the others, one of them with a quantum-safe key as well, and the vault makes it. It also tries to get more
 * out of the vault than the signers wrote.
 *
 * Every account is new and holds free test money. Their keys are never saved or printed.
 */
import {
  type Action,
  hybridKey,
  KEY_SENTENCE,
  openAnswers,
  type Payment,
  quantumSafeKey,
  type Seal,
  sealAnswer,
  signedByBoth,
  type SignSentence,
  VaultClient,
} from "@lionmouth/shared";
import { Address, type Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";

import { expect, say, step, xlm } from "./report.ts";
import {
  as,
  contractLink,
  createPool,
  createVault,
  newAccount,
  read,
  sendXlm,
  txLink,
  upload,
  waitForLedger,
  XLM,
  xlmBalance,
} from "./testnet.ts";

const UNIT = 10_000_000n;
/** Long enough to ask four questions and seal twelve answers before sealing closes. */
const NOTICE = 240;

const started = Date.now();
say("A call on Stellar testnet. This takes about six minutes.");

// The helper has no rights over the vault. It only pays network fees.
const [ama, kofi, esi, helper, acme] = await Promise.all([
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
  newAccount(),
]);
const people = { Ama: ama, Kofi: kofi, Esi: esi };
type Name = keyof typeof people;
const everyone: Name[] = ["Ama", "Kofi", "Esi"];

/** Esi's own account makes this key, and the vault wants the signatures of both. */
const quantum = quantumSafeKey(esi.signMessage(KEY_SENTENCE));
const signs: Record<Name, SignSentence> = {
  Ama: async (sentence) => ({ tag: "Ed25519", values: [ama.signMessage(sentence)] }),
  Kofi: async (sentence) => ({ tag: "Ed25519", values: [kofi.signMessage(sentence)] }),
  Esi: async (sentence) => signedByBoth(esi.signMessage(sentence), quantum, sentence),
};

/** One wallet can only have one transaction on its way at a time. */
const busy: Record<Name, Promise<unknown>> = {
  Ama: Promise.resolve(),
  Kofi: Promise.resolve(),
  Esi: Promise.resolve(),
};

step("Create a vault that can call one contract, and has a signer with a quantum-safe key");
const code = await upload("vault");
const { pool, hash: poolCreation } = await createPool(helper);
const { vault: vaultId, hash: creation } = await createVault(helper, code.wasmHash, {
  signers: people,
  payees: { Acme: acme },
  contracts: { Pool: pool },
  keys: { Esi: hybridKey(esi.publicKey(), quantum.fingerprint) },
});
say(`  Vault    ${contractLink(vaultId)}`);
say(`  Created  ${txLink(creation)}`);
say(`  Code     ${code.wasmHash}`);
say(`  Uploaded ${code.transaction ? txLink(code.transaction) : "before, so it is there already"}`);
say(`  Pool     ${contractLink(pool)}`);
say(`  Created  ${txLink(poolCreation)}`);
say(`  Funded   ${txLink(await sendXlm(helper, vaultId, 1_000n * UNIT))}`);

const reader = vaultAs(helper);
const settings = (await reader.settings()).result;
const payees = (await reader.payees()).result;

step("Ask four questions. None of them says which contract, which function or which values");
const opensAt = Math.floor(Date.now() / 1000) + NOTICE;
const lower = await ask("Ama", "Lower the fee");
const mixed = await ask("Kofi", "The fee for January");
const invest = await ask("Ama", "Put some money to work");
const greedy = await ask("Kofi", "Put a little more to work");

const vault = new Address(vaultId).toScVal();
const setFee = (bps: number) => call("set_fee", { owner: vault, bps: xdr.ScVal.scvU32(bps) });
const deposit = (units: bigint, named: bigint) =>
  call(
    "deposit",
    {
      owner: vault,
      token: new Address(XLM).toScVal(),
      amount: nativeToScVal(units, { type: "i128" }),
    },
    [{ payee: "Pool", asset: "XLM", amount: named }],
  );

step("Each signer writes the call down without seeing the others");
await Promise.all([
  ...everyone.map((who) => seal(lower, who, setFee(200))),
  // Someone told Ama that the new fee is 10%.
  seal(mixed, "Ama", setFee(1_000)),
  seal(mixed, "Kofi", setFee(100)),
  ...everyone.map((who) => seal(invest, who, deposit(400n * UNIT, 400n * UNIT))),
  // The call would take more than the money they name.
  ...everyone.map((who) => seal(greedy, who, deposit(500n * UNIT, 5n * UNIT))),
]);
await waitForLedger(opensAt);

step("Open the first. All three wrote the same call, so the vault makes it");
await open(lower);
const fee = await read(pool, "fee", [vault]);
expect(fee === 200, "the pool's fee is 200, and the vault set it");

step("Open the second. One signer was fooled, so nothing is called");
await open(mixed);
expect((await read(pool, "fee", [vault])) === 200, "the fee is still 200");

step("Open the third. The call takes the money they named, and no more");
await open(invest);
const deposited = await read(pool, "deposited", [vault, new Address(XLM).toScVal()]);
expect(deposited === 400n * UNIT, "the pool has 400 XLM of the vault");
expect((await xlmBalance(vaultId)) === 600n * UNIT, "the vault has the other 600");

step("Open the last. Its call asks for 500 XLM, but the signers only named 5");
const { answers } = await unlock(greedy);
const trick = (await reader.open({ question: greedy, answers })).result;
expect(trick.isErr(), "the vault refuses");
say(`    ${trick.unwrapErr().message.replace("\n", " ")}`);
expect((await xlmBalance(vaultId)) === 600n * UNIT, `the vault still has ${xlm(600n * UNIT)}`);

step("Check the record");
const done = (await reader.question({ question: lower })).result.unwrap();
expect(done.status.tag === "Done" && done.status.values[0].tag === "Call", "the call is recorded");
expect(done.answers.length === 3, "with all three answers");
say(`\nDone in ${Math.round((Date.now() - started) / 1000)} seconds.`);

function vaultAs(key: Keypair): VaultClient {
  return new VaultClient({ ...as(key), contractId: vaultId });
}

function call(name: string, values: Record<string, xdr.ScVal>, money: Payment[] = []): Action {
  const args = xdr.ScVal.scvVec(Object.values(values)).toXDR();
  const names = Object.keys(values);
  return { tag: "Call", values: [{ contract: "Pool", function: name, names, args, money }] };
}

async function ask(who: Name, label: string): Promise<number> {
  const signer = people[who].publicKey();
  const tx = await vaultAs(people[who]).ask({ signer, label, opens_at: BigInt(opensAt) });
  const sent = await tx.signAndSend();
  const id = sent.result.unwrap();
  say(`  ${who} asks question ${id}, "${label}"  ${txLink(sent.sendTransactionResponse!.hash)}`);
  return id;
}

function seal(id: number, who: Name, action: Action): Promise<void> {
  const done = busy[who].then(async () => {
    const own = vaultAs(people[who]);
    const question = (await own.question({ question: id })).result.unwrap();
    const { sentence, hash, signature, locked } = await sealAnswer({
      vault: vaultId,
      settings,
      payees,
      question,
      signer: settings.signers.find((signer) => signer.name === who)!,
      action,
      sign: signs[who],
    });
    const signer = people[who].publicKey();
    const tx = await own.seal({ question: id, signer, hash, signature, locked });
    const sent = await tx.signAndSend();
    sent.result.unwrap();
    say(`  ${who} signs "${sentence}"`);
    say(`    ${signature.tag}, sealed  ${txLink(sent.sendTransactionResponse!.hash)}`);
  });
  busy[who] = done.catch(() => {});
  return done;
}

/** Reads the sealed answers back using only public information, as any stranger could. */
async function unlock(id: number) {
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
  expect(opened.unusable.length === 0, "every sealed answer opened with drand's public key");
  return opened;
}

async function open(id: number): Promise<void> {
  const { answers } = await unlock(id);
  const tx = await reader.open({ question: id, answers });
  const sent = await tx.signAndSend();
  const { tag } = sent.result.unwrap();
  const says = tag === "Done" ? "Called" : tag === "NoMatch" ? "No match, nothing called" : tag;
  say(`  ${says}  ${txLink(sent.sendTransactionResponse!.hash)}`);
}
