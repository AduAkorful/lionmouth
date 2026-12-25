import { isDrill, type QuestionView } from "@lionmouth/shared";
import { Suspense, useEffect, useRef, useState } from "react";

import { useNow } from "../ui/clock.tsx";
import { Message } from "../ui/not-found.tsx";
import { screen } from "../ui/screen.tsx";
import { drillOf } from "./drill.ts";
import { DrillScreen } from "./drill-screen.tsx";
import { ResultScreen } from "./result-screen.tsx";
import { SealedScreen } from "./sealed-screen.tsx";
import { hasSealed, stageOf, wasOpened } from "./tally.ts";
import { hereAt, useVaultHere, VaultContext } from "./vault-context.tsx";

/** Writing an answer takes Stellar's library and the encryption. Looking at a request doesn't. */
export const AnswerScreen = screen(async () => (await import("./answer-screen.tsx")).AnswerScreen);

/** One request, from the first answer to the result. It follows along as things happen. */
export function QuestionScreen({ id }: { id: number }) {
  const here = useVaultHere();
  const { vault, me } = here;
  const now = useNow();
  const question = vault.questions.find((question) => question.id === id);
  const { shown, revealed } = useReveal(question, vault.signers.length);

  if (!question || !shown) {
    return (
      <Message title="This request isn't here">
        The multisig has no request with this number, or it is older than the newest 50.
      </Message>
    );
  }
  if (shown === "result") {
    const then = hereAt(here, question);
    const drill = drillOf(then.vault, question, then.people);
    return (
      <VaultContext value={then}>
        {drill ? (
          <DrillScreen question={question} result={drill} />
        ) : (
          <ResultScreen question={question} />
        )}
      </VaultContext>
    );
  }
  const mustAnswer =
    me !== null &&
    stageOf(question, now) === "sealing" &&
    !hasSealed(question, me) &&
    // The bills of a drill are made out by the payees, so without any there is nothing to answer.
    !(isDrill(question) && vault.payees.length === 0);
  return mustAnswer ? (
    // Another wallet starts with an empty form, and never hands in what this one signed.
    <Suspense
      fallback={
        <p className="loading" role="status">
          Getting the form ready
        </p>
      }
    >
      <AnswerScreen key={me.wallet} question={question} me={me} />
    </Suspense>
  ) : (
    <SealedScreen question={question} revealed={revealed} />
  );
}

/** How long each answer takes to unravel, and how long all of them stay before the result. */
const FIRST = 500;
const EACH = 420;
const LAST = 2_900;
/** Many signers open faster, so nobody waits for fifteen of them. */
const ALL = 2_100;

/**
 * If the answers open while someone is watching, they see it happen: one part after another, then
 * the result. Whoever comes later sees the result at once.
 */
function useReveal(question: QuestionView | undefined, signers: number) {
  const status = question?.status;
  const sawItSealed = useRef(status === "asked");
  const [step, setStep] = useState(0);
  const done = signers + 1;
  const opened = question !== undefined && wasOpened(question);
  const plays = opened && sawItSealed.current && step < done;

  useEffect(() => {
    if (!opened || !sawItSealed.current) return;
    const each = Math.min(EACH, ALL / signers);
    const timers = Array.from({ length: signers }, (_, i) =>
      setTimeout(() => setStep(i + 1), FIRST + i * each),
    );
    timers.push(setTimeout(() => setStep(signers + 1), FIRST + signers * each + LAST));
    return () => timers.forEach(clearTimeout);
  }, [opened, signers]);

  if (status === undefined) return { shown: null, revealed: 0 };
  const shown = status === "asked" || plays ? "sealed" : "result";
  return { shown, revealed: opened ? step : 0 };
}
