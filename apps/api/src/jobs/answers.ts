import { setTimeout as sleep } from "node:timers/promises";

import {
  type Action,
  actionKey,
  type Answer,
  type DrandClient,
  fetchKey,
  openAnswers,
  type Question,
  type Settings,
  viewAction,
} from "@lionmouth/shared";

import { Unavailable } from "../errors.ts";
import type { Reader } from "../stellar/reader.ts";

/** How long drand may take to give a key, in milliseconds. */
const PATIENCE = 10_000;

export interface Unlocked {
  settings: Settings;
  question: Question;
  answers: Answer[];
  /** The wallets of those whose sealed answer can't be read, or can't be acted on. */
  unusable: string[];
}

/** Unlocking is heavy work, so it is done for one question at a time. */
let turn: Promise<unknown> = Promise.resolve();

/** Reads a question, and unlocks each answer that can be read with the key drand has published. */
export async function unlockAnswers(
  reader: Reader,
  drand: DrandClient,
  vault: string,
  id: number,
): Promise<Unlocked> {
  const { settings, payees } = await reader.terms(vault);
  const signers = settings.signers.map((signer) => signer.wallet);
  const { question, seals } = await reader.question(vault, id, signers);
  const key = await Promise.race([
    fetchKey(Number(question.opens_at), drand),
    sleep(PATIENCE, null, { ref: false }).then(() => {
      throw new Unavailable("drand didn't give the key in time.");
    }),
  ]);
  const opening = turn.then(() =>
    openAnswers({ vault, settings, payees, question, seals, drand: key }),
  );
  turn = opening.catch(() => {});
  return { settings, question, ...(await opening) };
}

/** "Kofi's answer", or "Kofi's and Esi's answers". */
export function answersOf(settings: Settings, wallets: readonly string[]): string {
  const whose = settings.signers
    .filter(({ wallet }) => wallets.includes(wallet))
    .map(({ name }) => `${name}'s`);
  return `${new Intl.ListFormat("en").format(whose)} ${whose.length === 1 ? "answer" : "answers"}`;
}

/** What most of these answers say, and how many do. */
export function mostAlike(answers: readonly Answer[]): { action: Action | null; count: number } {
  const counts = new Map<string, number>();
  let most: { action: Action | null; count: number } = { action: null, count: 0 };
  for (const { action } of answers) {
    const key = actionKey(viewAction(action));
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (count > most.count) most = { action, count };
  }
  return most;
}
