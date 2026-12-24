import type { QuestionView } from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { useAccount } from "../account/account-context.tsx";
import { api } from "../data/api.ts";
import { writeStop } from "../data/stellar.ts";
import type { Person } from "../data/people.ts";
import { useShowVault } from "../data/queries.ts";
import { reasonOf } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Hint } from "../ui/hint.tsx";
import { deedOf, nounOf } from "./action.ts";
import { endsPlace } from "./change-words.ts";
import { useVaultHere } from "./vault-context.tsx";

/** Lets one signer stop a decision that waits, or give up on answers that don't open. */
export function StopButton({ question, me }: { question: QuestionView; me: Person }) {
  const { vault } = useVaultHere();
  const { signTransaction } = useAccount();
  const showVault = useShowVault();
  const [asking, setAsking] = useState(false);
  /** It left this browser, so it may have worked even if nobody says so. */
  const sent = useRef(false);
  const noun = nounOf(question.action);
  const effect = question.action
    ? `The multisig won't ${deedOf(question.action, vault.assets).act}.`
    : "Its answers will never count, and nothing is done.";
  const stop = useMutation({
    mutationFn: async () => {
      sent.current = false;
      const written = await writeStop(vault.id, me.wallet!, question.id);
      const transaction = await signTransaction(
        written,
        `Stop "${question.label}" in ${vault.name}. ${effect}`,
      );
      sent.current = true;
      return api.send(vault.id, { transaction });
    },
    onSuccess: ({ vault }) => {
      setAsking(false);
      showVault(vault);
    },
  });
  // This button goes once the page knows. Until then it must not look as if nothing had happened.
  if (stop.isSuccess) {
    return <p role="status">You stopped this {noun}. This page catches up in a moment.</p>;
  }
  return (
    <>
      <button type="button" className="btn stop" onClick={() => setAsking(true)}>
        Stop this {noun}
      </button>
      {asking && (
        <Dialog
          title={`Stop this ${noun}?`}
          onClose={stop.isPending ? null : () => setAsking(false)}
        >
          <p>{effect} This can't be undone, but you can ask the signers again.</p>
          {endsPlace(question.action) && (
            <p>
              If they ask for a change like this again in the next 30 days, you can't stop that one.
              That way nobody can hold on to a stolen key.
            </p>
          )}
          <div className="row">
            <Button className="btn stop" busy={stop.isPending} onClick={() => stop.mutate()}>
              {stop.isPending ? "Stopping it" : `Stop this ${noun}`}
            </Button>
            {/* Closing this wouldn't take the stop back any more. */}
            {!stop.isPending && (
              <button type="button" className="link" onClick={() => setAsking(false)}>
                Keep it
              </button>
            )}
          </div>
          <Hint>
            {stop.error &&
              `This ${noun} ${sent.current ? "may not be" : "is not"} stopped. ${reasonOf(stop.error)}`}
          </Hint>
        </Dialog>
      )}
    </>
  );
}
