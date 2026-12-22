import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

import { DRAND, fetchKey, lock, unlock, type DrandClient } from "./lock.js";
import { hashSentence, writeSentence } from "./sentence.js";
import type { Answer, Payee, Payment, Question, Seal, Settings, Signer } from "./vault/index.js";

/** Asks a wallet to show a sentence and sign it, as SEP-53 describes. */
export type SignMessage = (sentence: string) => Promise<Uint8Array>;

export interface SealedAnswer extends Seal {
  signature: Uint8Array;
  /** The words that were signed. Keep them private until the question opens. */
  sentence: string;
  /** The answer itself, for opening it by hand if the locked copy can't be used. */
  answer: Answer;
}

/** Turns what a signer typed into a sealed answer. This must run on the signer's own device. */
export async function sealAnswer(input: {
  vault: string;
  settings: Settings;
  question: Question;
  signer: Signer;
  payment: Payment;
  signMessage: SignMessage;
  drand?: DrandClient;
}): Promise<SealedAnswer> {
  const { vault, settings, question, signer, payment, signMessage, drand = DRAND } = input;
  const secret = randomBytes(16);
  const sentence = sentenceFor(vault, settings, question, signer, { payment, secret });

  const signature = await signMessage(sentence);
  const address = StrKey.encodeEd25519PublicKey(signer.key);
  if (!Keypair.fromPublicKey(address).verifyMessage(sentence, signature)) {
    throw new Error("The wallet signed with a different key, or signed something else.");
  }
  return {
    sentence,
    signature,
    hash: hashSentence(sentence),
    locked: await lock({ payment, secret }, Number(question.opens_at), drand),
    answer: { signer: signer.wallet, action: { tag: "Pay", values: [payment] }, secret },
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
      const { payment, secret } = await unlock(seal.locked, key);
      const sentence = sentenceFor(vault, settings, question, signer, { payment, secret });
      if (bytesToHex(hashSentence(sentence)) !== bytesToHex(seal.hash))
        throw new Error("Not what was sealed.");
      if (!payees.some((payee) => payee.name === payment.payee)) throw new Error("Unknown payee.");
      answers.push({ signer: signer.wallet, action: { tag: "Pay", values: [payment] }, secret });
    } catch {
      unusable.push(signer.wallet);
    }
  }
  return { answers, unusable };
}

function sentenceFor(
  vault: string,
  settings: Settings,
  question: Question,
  signer: Signer,
  { payment, secret }: { payment: Payment; secret: Uint8Array },
): string {
  const asset = settings.assets.find((asset) => asset.code === payment.asset);
  if (!asset) throw new RangeError("This vault doesn't hold that asset.");
  return writeSentence({
    label: question.label,
    signer: signer.name,
    question: question.id,
    vault,
    payment,
    decimals: asset.decimals,
    secret,
  });
}
