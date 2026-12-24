import type { QuestionView } from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useSyncExternalStore } from "react";

import { now } from "../data/time.ts";
import { reasonOf } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Hint } from "../ui/hint.tsx";
import { useVaultHere } from "../vault/vault-context.tsx";
import { linkTo } from "../vault/words.ts";
import { calendarFile, calendarName } from "./calendar.ts";
import { remindingOf, subscribe, turnOff, turnOn } from "./device.ts";

/** Whether this device reminds this wallet, and a way to change that. */
export function useReminding(wallet: string) {
  const reminding = useSyncExternalStore(subscribe, () => remindingOf(wallet));
  const change = useMutation({
    mutationFn: (on: boolean) => (on ? turnOn(wallet) : turnOff(wallet)),
  });
  return { reminding, change, problem: change.error && reasonOf(change.error) };
}

interface RemindMeProps {
  wallet: string;
  /** What it is good for, where nothing else on the screen says so. */
  why?: string;
  /** Another way to remember, next to it. */
  children?: ReactNode;
}

/** Offers to remind a signer on this device. Once they have said yes, there is nothing more to offer. */
export function RemindMe({ wallet, why, children }: RemindMeProps) {
  const { reminding, change, problem } = useReminding(wallet);
  const offer = reminding === "off" && (
    <Button className="btn slim line" busy={change.isPending} onClick={() => change.mutate(true)}>
      {change.isPending ? "Turning reminders on" : "Remind me on this device"}
    </Button>
  );
  const says =
    reminding === "home-screen"
      ? "For reminders on this device, add Lionmouth to your home screen and open it from there."
      : reminding === "on" && change.isSuccess
        ? "Reminders are on. You can turn them off in your account."
        : null;
  if (!offer && !says && !problem && !children) return null;
  return (
    <div className="remind">
      {why && offer ? (
        <div className="note">
          <span>{why}</span>
          {offer}
        </div>
      ) : (
        (offer || children) && (
          <div className="row">
            {offer}
            {children}
          </div>
        )
      )}
      <p className="small soft" role="status">
        {says}
      </p>
      <Hint>{problem}</Hint>
    </div>
  );
}

/** For whoever trusts their calendar more, or has a browser that can't remind them. */
export function AddToCalendar({
  question,
  answered,
}: {
  question: QuestionView;
  answered: boolean;
}) {
  const { vault } = useVaultHere();
  const save = () => {
    const entry = { question, vault, link: linkTo(vault.id, question.id), answered };
    const file = new Blob([calendarFile(entry, now())], { type: "text/calendar" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = calendarName(question.label);
    link.click();
    // The browser has to have read it by then.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  return (
    <button type="button" className="link" onClick={save}>
      Add to calendar
    </button>
  );
}
