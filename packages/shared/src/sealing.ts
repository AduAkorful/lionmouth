import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";

import { flawInAction } from "./actions.js";
import { DRAND, fetchKey, lock, unlock, type DrandClient } from "./lock.js";
import { hashSentence, writeSentence } from "./sentence.js";
import { hasSigned } from "./signatures.js";
import type {
  Action,
  Answer,
  Payee,
  Question,
  Seal,
  Settings,
  Signature,
  Signer,
} from "./vault/index.js";

/** Asks a wallet to show a sentence and sign it with the signer's own kind of key. */
export type SignSentence = (sentence: string) => Promise<Signature>;

export interface SealedAnswer extends Seal {
  signature: Signature;
  /** The words that were signed. Keep them private until the question opens. */
  sentence: string;
  /** The answer itself, for opening it by hand if the locked copy can't be used. */
  answer: Answer;
}

/**
 * Turns what a signer typed into a sealed answer. This must run on the signer's own device. Throws
 * before the wallet is asked if the vault would never take the answer.
 */
export async function sealAnswer(input: {
  vault: string;
  settings: Settings;
  payees: readonly Payee[];
  question: Question;
  signer: Signer;
  action: Action;
  sign: SignSentence;
  drand?: DrandClient;
}): Promise<SealedAnswer> {
  const { vault, settings, payees, question, signer, action, sign, drand = DRAND } = input;
  const flaw = flawInAction({ settings, payees }, action);
  if (flaw) throw new RangeError(flaw);
  const secret = randomBytes(16);
  const sentence = sentenceFor(vault, settings, question, signer, { action, secret });

  const signature = await sign(sentence);
  if (!hasSigned(signer.key, sentence, signature)) {
    throw new Error("The wallet signed with a different key, or signed something else.");
  }
  return {
    sentence,
    signature,
    hash: hashSentence(sentence),
    locked: await lock({ action, secret }, Number(question.opens_at), drand),
    answer: { signer: signer.wallet, action, secret },
  };
}

/**
 * Unlocks every sealed answer it can, once the question's time has come. Anyone can do this. Throws
 * if the key isn't available yet.
 *
 * `unusable` lists the signers whose locked copy didn't hold an answer the vault would accept. They
 * are left out because the vault refuses a whole call over one bad answer, which would otherwise let
 * one signer stop everyone else from opening.
 */
export async function openAnswers(input: {
  vault: string;
  settings: Settings;
  payees: readonly Payee[];
  question: Question;
  /** Each signer's sealed answer, by wallet. */
  seals: ReadonlyMap<string, Seal>;
  drand?: DrandClient;
}): Promise<{ answers: Answer[]; unusable: string[] }> {
  const { vault, settings, payees, question, seals, drand = DRAND } = input;
  const key = await fetchKey(Number(question.opens_at), drand);
  const answers: Answer[] = [];
  const unusable: string[] = [];
  for (const signer of settings.signers) {
    const seal = seals.get(signer.wallet);
    if (!seal) continue;
    try {
      const { action, secret } = await unlock(seal.locked, key);
      const flaw = flawInAction({ settings, payees }, action);
      if (flaw) throw new Error(flaw);
      const sentence = sentenceFor(vault, settings, question, signer, { action, secret });
      if (bytesToHex(hashSentence(sentence)) !== bytesToHex(seal.hash))
        throw new Error("Not what was sealed.");
      answers.push({ signer: signer.wallet, action, secret });
    } catch {
      unusable.push(signer.wallet);
    }
    // Each answer is a good deal of work, so let whatever else is waiting go first.
    await new Promise((resolve) => setTimeout(resolve));
  }
  return { answers, unusable };
}

function sentenceFor(
  vault: string,
  { assets }: Settings,
  { id, label }: Question,
  signer: Signer,
  answer: Pick<Answer, "action" | "secret">,
): string {
  return writeSentence({ label, signer: signer.name, question: id, vault, assets, ...answer });
}
