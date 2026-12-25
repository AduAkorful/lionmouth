import {
  type Action,
  actionKey,
  type QuestionView,
  sealAnswer,
  type SealedAnswer,
  viewAction,
} from "@lionmouth/shared";
import { useEffect, useRef } from "react";

import { useAccount } from "../account/account-context.tsx";
import { api } from "../data/api.ts";
import { ANSWERED, writeSeal } from "../data/calls.ts";
import { answers } from "../data/keep.ts";
import type { Person } from "../data/people.ts";
import { useShowVault } from "../data/queries.ts";
import { findFlaw, readQuestion, sealedHash } from "../data/reads.ts";
import { useVaultHere } from "./vault-context.tsx";

/**
 * Signs an answer, locks it in this browser, and only then lets it leave.
 *
 * The wallet approves twice: the sentence, which is what the vault goes by, and then handing it in.
 * Without the second, anyone could hand something else in under this signer's name.
 */
export function useSeal(question: QuestionView, me: Person, say: (step: string | null) => void) {
  const { vault } = useVaultHere();
  const { signAnswer, signTransaction } = useAccount();
  const showVault = useShowVault();
  /** Signed but maybe never received. The vault takes one answer, so this is the one to hand in. */
  const signed = useRef<{ key: string; answer: SealedAnswer } | null>(null);
  /** This screen goes when the time to answer is over, and no wallet should be asking after that. */
  const over = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    over.current = controller;
    return () => controller.abort();
  }, []);

  const sign = async (action: Action) => {
    say("Reading the question from Stellar.");
    const { question: asked, ...terms } = await readQuestion(vault.id, question.id);
    const { settings } = terms;
    const signer = settings.signers.find(({ wallet }) => wallet === me.wallet);
    if (!signer) throw new Error("This wallet isn't one of the multisig's signers.");
    if (asked.label !== question.label || Number(asked.opens_at) !== question.opensAt) {
      throw new Error("The multisig itself describes this request differently. Don't sign this.");
    }
    // The form was made for the contract that this page shows, so it has to be the vault's own.
    if (action.tag === "Call") {
      const { contract } = action.values[0];
      const [here, there] = [vault.contracts, settings.contracts].map(
        (list) => list.find(({ name }) => name === contract)?.address,
      );
      if (!there || here !== there) {
        throw new Error(
          `The multisig itself knows ${contract} by another address. Don't sign this.`,
        );
      }
    }
    const flaw = action.tag === "Change" ? await findFlaw(vault.id, action.values[0]) : null;
    if (flaw) throw new Error(flaw);
    if (await sealedHash(vault.id, question.id, signer.wallet)) throw new Error(ANSWERED);
    say("First, sign your answer in your wallet.");
    const answer = await sealAnswer({
      ...terms,
      question: asked,
      signer,
      action,
      sign: async (sentence) => {
        const signature = await signAnswer(sentence, signer.key, {
          advice: `${lookAt(action)} The codes at the end tie it to this multisig.`,
          signal: over.current?.signal,
        });
        say("Locking your answer in this browser.");
        return signature;
      },
    });
    answers.keep(vault.id, question.id, answer, settings);
    return answer;
  };

  return async (action: Action) => {
    const key = actionKey(viewAction(action));
    if (signed.current?.key !== key) signed.current = { key, answer: await sign(action) };
    const written = await writeSeal(vault.id, question.id, signed.current.answer);
    if (written === null) {
      showVault(await api.vault(vault.id));
      return;
    }
    say("It's locked. Now approve handing it in.");
    const transaction = await signTransaction(
      written,
      `Hand in your locked answer to ${question.label}. Nobody can read it before it opens.`,
      { signal: over.current?.signal },
    );
    say("Handing it in.");
    const reply = await api.send(vault.id, { transaction });
    showVault(reply.vault);
  };
}

function lookAt(action: Action): string {
  if (action.tag === "Pay") return "Check who gets paid and how much.";
  if (action.tag === "Call") return "Check the function and every value.";
  const [change] = action.values;
  if (change.tag.startsWith("Remove")) return "Check who or what is removed.";
  const hasKey = change.values.some(
    (value) => typeof value === "object" && "key" in value && value.key.tag === "Hybrid",
  );
  const what = hasKey ? "address and key" : "address";
  return `Check the whole ${what}, letter by letter, against what you were given.`;
}
