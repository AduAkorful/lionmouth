/**
 * Asks Stellar directly, without our backend in between. Whatever a signer is about to sign is read
 * here, so a hacked backend can't put false words in front of them.
 */
import {
  actionKey,
  ASSETS,
  type Payee,
  type Question,
  type QuestionView,
  type Settings,
  VAULT_RELEASES,
  VaultClient,
  type VaultView,
  viewAction,
} from "@lionmouth/shared";

import { type Facts, factsOfView, firstDifference, sayKey, viewKey } from "./facts.ts";
import { toHex } from "./hex.ts";
import { PASSPHRASE, RPC_URL, server, stellarTime } from "./network.ts";

const DAY = 86_400;
/** The vault's own limits: answers open within 14 days, and can still be opened for one more. */
const LONGEST_NOTICE = 14 * DAY;
const GRACE = DAY;
/** The backend shows this many of the newest requests, and every older one that is still open. */
const SHOWN = 50;
/** How far back the check goes at most, and how many requests it reads at once. */
const FURTHEST = 300;
const AT_ONCE = 10;

/** This contract isn't a vault Lionmouth can vouch for, so nobody should sign anything for it. */
export class Distrusted extends Error {}

const client = (vault: string) =>
  new VaultClient({ contractId: vault, rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE, server });

/** Asks a vault questions, once it is certain that it is one of ours. */
export async function reader(vault: string): Promise<VaultClient> {
  await trust(vault);
  return client(vault);
}

const trusted = new Map<string, Promise<Settings>>();

/**
 * Reads a vault's settings, but only if it runs code that Lionmouth released and its assets are the
 * real ones. Any other contract could answer anything, and could slip a transfer of the signer's own
 * money into whatever they sign. Neither can change, so a vault is checked once.
 */
export function trust(vault: string): Promise<Settings> {
  const known = trusted.get(vault);
  if (known) return known;
  const checking = check(vault);
  trusted.set(vault, checking);
  checking.catch(() => trusted.delete(vault));
  return checking;
}

async function check(vault: string): Promise<Settings> {
  const code = await readCode(vault);
  if (code === null || !VAULT_RELEASES.includes(code)) {
    throw new Distrusted("Its code isn't a version that Lionmouth released.");
  }
  const { result: settings } = await client(vault).settings();
  // A vault takes any token under any name, so somebody could call their own contract "USDC".
  for (const { code, token } of settings.assets) {
    if (!ASSETS.some((asset) => asset.code === code && asset.token === token)) {
      throw new Distrusted(`Its ${code} isn't the real ${code}.`);
    }
  }
  return settings;
}

/** The hash of the code a contract runs, in hex. Null for a contract that has none of its own. */
export async function readCode(contract: string): Promise<string | null> {
  const { executable } = await server.getContractInstance(contract);
  return executable.type === "contractExecutableWasm" ? toHex(executable.wasmHash.value) : null;
}

/** Everything a signer needs to answer a question, in the vault's own words. */
export async function readQuestion(
  vault: string,
  id: number,
): Promise<{ settings: Settings; question: Question; payees: Payee[] }> {
  const settings = await trust(vault);
  const [question, payees] = await Promise.all([
    client(vault).question({ question: id }),
    client(vault).payees(),
  ]);
  return { settings, question: question.result.unwrap(), payees: payees.result };
}

/** The hash of the answer a signer has handed in, in hex, or null if there is none. */
export async function sealedHash(vault: string, question: number, signer: string) {
  const { result } = await (await reader(vault)).sealed({ question, signer });
  return result ? toHex(result.hash) : null;
}

/**
 * The number of a question that this signer asked with this name and one of these opening times, or
 * null if none of them reached the vault. It looks at the newest few.
 */
export async function findAsked(
  vault: string,
  signer: string,
  label: string,
  opensAt: readonly number[],
): Promise<number | null> {
  const { result: latest } = await (await reader(vault)).latest();
  const asked = await readQuestions(vault, newest(latest, AT_ONCE));
  const found = asked.find(
    (question) =>
      question.asked_by === signer &&
      question.label === label &&
      opensAt.includes(Number(question.opens_at)),
  );
  return found?.id ?? null;
}

const newest = (latest: number, count: number) =>
  Array.from({ length: Math.min(count, latest) }, (_, i) => latest - i);

const readQuestions = (vault: string, ids: readonly number[]): Promise<Question[]> =>
  Promise.all(
    ids.map(async (id) => {
      const { result } = await client(vault).question({ question: id });
      return result.unwrap();
    }),
  );

/** Reads what a vault is from the vault itself. */
export async function readFacts(vault: string): Promise<Facts> {
  const [settings, { result: payees }] = await Promise.all([trust(vault), client(vault).payees()]);
  return {
    name: settings.name,
    signers: settings.signers.map(({ name, wallet, key }) => ({
      name,
      wallet,
      key: sayKey(viewKey(key)),
    })),
    needed: settings.rules.needed,
    wait: Number(settings.rules.wait),
    assets: settings.assets.map(({ code, token, decimals }) => ({ code, token, decimals })),
    payees: payees.map(({ name, wallet }) => ({ name, wallet })),
    contracts: settings.contracts.map(({ name, address }) => ({ name, address })),
  };
}

/** What a vault really is doesn't match these facts. Gives the reason in plain words, or null. */
export async function compareFacts(vault: string, facts: Facts): Promise<string | null> {
  try {
    return firstDifference(await readFacts(vault), facts);
  } catch (error) {
    if (error instanceof Distrusted) return error.message;
    throw error;
  }
}

/**
 * Compares what the backend shows with what the vault itself says. Returns the first difference in
 * plain words, or null if there is none.
 */
export const compare = async (view: VaultView): Promise<string | null> =>
  (await compareFacts(view.id, factsOfView(view))) ?? (await compareQuestions(view));

/** Questions that can't change any more, so they are read only once. */
const settled = new Map<string, Map<number, Question>>();

/**
 * Looks at every question that can still lead to something, however many newer ones there are,
 * because those are the ones a signer could still answer or stop.
 */
async function compareQuestions(view: VaultView): Promise<string | null> {
  // The time comes from Stellar too. By a false clock, one that still waits would seem over.
  const [{ result: latest }, now] = await Promise.all([client(view.id).latest(), stellarTime()]);
  const known = settled.get(view.id) ?? new Map<number, Question>();
  settled.set(view.id, known);
  const shown = new Map(view.questions.map((question) => [question.id, question]));
  const extra = view.questions.find(({ id }) => id > latest);
  if (extra) return `The vault has no request called "${extra.label}".`;

  const ids = newest(latest, FURTHEST);
  for (let from = 0; from < ids.length; from += AT_ONCE) {
    const batch = ids.slice(from, from + AT_ONCE);
    const read = await readQuestions(
      view.id,
      batch.filter((id) => !known.has(id)),
    );
    const all = new Map([...known, ...read.map((question) => [question.id, question] as const)]);
    for (const id of batch) {
      const question = all.get(id)!;
      const over = isOver(question, now);
      if (over) known.set(id, question);
      const here = shown.get(id);
      const difference = here
        ? compareQuestion(question, here, over)
        : over && id <= latest - SHOWN
          ? null
          : `"${question.label}" isn't shown here.`;
      if (difference) return difference;
    }
    // Everything older was asked earlier, so it opens at most 14 days after this one does. Then it
    // had a day to be opened, its wait, and a day to be done.
    const oldest = Number(all.get(batch.at(-1)!)!.opens_at);
    if (oldest + LONGEST_NOTICE + GRACE + view.wait + GRACE <= now) return null;
  }
  return ids.length < latest ? "It has too many recent requests to check them all." : null;
}

const isOpen = ({ status }: Question) => status.tag === "Asked" || status.tag === "Waiting";

/** Whether a question is settled, or ran out of time before anybody settled it. */
function isOver(question: Question, now: number): boolean {
  const { status, opens_at } = question;
  const last = Number(status.tag === "Waiting" ? status.values[1] : opens_at) + GRACE;
  return !isOpen(question) || last <= now;
}

const STATUS = {
  Asked: "asked",
  Waiting: "waiting",
  Done: "done",
  NoMatch: "no-match",
  Stopped: "stopped",
  Abandoned: "stopped",
} as const satisfies Record<Question["status"]["tag"], QuestionView["status"]>;

function compareQuestion(question: Question, here: QuestionView, over: boolean): string | null {
  const { label, status } = question;
  if (here.label !== label) return `The request called "${here.label}" is really "${label}".`;
  if (here.opensAt !== Number(question.opens_at)) return `"${label}" opens at a different time.`;
  if (here.status !== (isOpen(question) && over ? "expired" : STATUS[status.tag])) {
    return `"${label}" isn't at the stage this page shows.`;
  }
  if (status.tag === "Waiting" && here.waitsUntil !== Number(status.values[1])) {
    return `"${label}" is done at a different time.`;
  }
  const does =
    status.tag === "Done" || status.tag === "Waiting" || status.tag === "Stopped"
      ? viewAction(status.values[0])
      : null;
  if (keyOf(here.action) !== keyOf(does)) return `"${label}" does something else.`;

  const wrote = question.answers.map(
    ({ signer, action }) => signer + actionKey(viewAction(action)),
  );
  const shown = here.answers.map(({ signer, action }) => signer + actionKey(action));
  return wrote.sort().join() === shown.sort().join()
    ? null
    : `The answers to "${label}" are different.`;
}

const keyOf = (action: QuestionView["action"]) => action && actionKey(action);
