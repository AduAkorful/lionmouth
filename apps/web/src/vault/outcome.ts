/** Tells what came of a request, once its answers are open. */
import type { QuestionView, VaultView } from "@lionmouth/shared";

import type { Person } from "../data/people.ts";
import { lengthInWords, whenOf } from "../data/time.ts";
import { count, list, moneyOf, sentence } from "../data/words.ts";
import { deedOf, nounOf, onlyPays } from "./action.ts";
import type { Tally } from "./tally.ts";

export interface Outcome {
  title: string;
  says: string;
}

export function outcomeOf(
  vault: VaultView,
  question: QuestionView,
  tally: Tally,
  now: number,
  /** Whether to say that it can be stopped. A signer has a countdown and a button for it below. */
  { stop }: { stop: boolean },
): Outcome {
  const { action, status, sealedBy, label } = question;
  const { agreed, differed, unopened, missing } = tally;
  const { needed } = vault;
  const mineFirst = [...agreed].sort((a, b) => Number(b.isMe) - Number(a.isMe));
  const wrote = `${sentence(list(mineFirst.map(called)))} signed the same answer`;
  const nothing = onlyPays(vault, question) ? "nothing was paid" : "nothing happened";

  if (status === "done" && action) return whenDone(vault, question, tally, wrote);
  if (status === "waiting" && action) return whileWaiting(vault, question, tally, wrote, now, stop);
  if (status === "stopped") {
    const everyone = [...agreed, ...differed, ...unopened, ...missing];
    const stopper = everyone.find(({ wallet }) => wallet === question.stoppedBy);
    const before = action ? "" : " before its answers could be counted";
    return {
      title: `Stopped, so ${nothing}`,
      says: `${sentence(stopper ? called(stopper) : "a signer")} stopped this ${nounOf(action)}${before}. To go ahead after all, ask again and let everyone answer from the start.`,
    };
  }
  if (status === "expired" && action) {
    return {
      title: "It ran out of time",
      says: `${wrote}, but the vault couldn't ${deedOf(action, vault.assets)} within a day of the wait ending. So ${nothing}, and it can't any more. Ask again if it still should.`,
    };
  }
  if (status === "expired") {
    return {
      title: "Nobody opened it in time",
      says: `The answers weren't opened before the vault stopped accepting them, so ${nothing}. Ask again to try once more.`,
    };
  }
  const least = `At least ${count(needed).toLowerCase()} signatures have to be on the same answer.`;
  if (sealedBy.length < needed) {
    return {
      title: `Too few signed, so ${nothing}`,
      says: `${least} If you ask again, tell the others: Lionmouth doesn't send messages.`,
    };
  }
  return {
    title: `No match, so ${nothing}`,
    says: onlyPays(vault, question)
      ? `${least} Check your copies of ${label} together, then ask again.`
      : `${least} Find out together why you wrote different things, then ask again.`,
  };
}

/** Only what is known to have happened. Stellar forgets the steps on the way after a week. */
function whenDone(
  { assets, wait }: VaultView,
  { action, history }: QuestionView,
  { differed, unopened, missing }: Tally,
  wrote: string,
): Outcome {
  const all = differed.length + unopened.length + missing.length === 0;
  const waited = history.some(({ kind }) => kind === "waiting");
  const how = all
    ? `, so the vault ${action!.kind === "pay" ? "paid" : "made the call"} ${waited ? "without waiting any longer" : "at once"}.`
    : waited
      ? `. The ${nounOf(action)} waited ${lengthInWords(wait)}, and nobody stopped it.`
      : `, and nobody stopped the ${nounOf(action)}.`;
  return {
    title:
      action!.kind === "pay"
        ? `${action!.payee} was paid ${moneyOf(action!, assets)}`
        : `The vault called ${action!.function} on ${action!.contract}`,
    says: wrote + how,
  };
}

function whileWaiting(
  { assets, wait }: VaultView,
  { action, waitsUntil, problem }: QuestionView,
  { differed, unopened, missing }: Tally,
  wrote: string,
  now: number,
  stop: boolean,
): Outcome {
  const pay = action!.kind === "pay" ? action! : null;
  const call = action!.kind === "call" ? action! : null;
  const over = waitsUntil !== null && waitsUntil <= now;
  if (over && problem) {
    return {
      title: pay ? `${pay.payee} can't be paid yet` : `${call!.function} can't be called yet`,
      says: `${wrote}, and the wait is over, but something is in the way. Until it is done, any one signer can still stop it.`,
    };
  }
  if (over) {
    return {
      title: pay
        ? `${pay.payee} is being paid ${moneyOf(pay, assets)}`
        : `The vault is calling ${call!.function} on ${call!.contract}`,
      says: `${wrote}, and the wait is over. It happens in a moment. Until it does, any one signer can still stop it.`,
    };
  }
  const reasons = [
    differed.length > 0 &&
      `${list(differed.map(called))} signed ${differed.length === 1 ? "a different one" : "something else"}`,
    unopened.length > 0 &&
      `${list(unopened.map(whose))} ${unopened.length === 1 ? "answer" : "answers"} couldn't be opened`,
    missing.length > 0 && `${list(missing.map(called))} didn't sign`,
  ].filter((reason) => reason !== false);
  const when = whenOf(waitsUntil ?? now, now);
  return {
    title: pay
      ? `${pay.payee} gets ${moneyOf(pay, assets)} ${when}`
      : `The vault calls ${call!.function} ${when}`,
    says: `${wrote}, but ${list(reasons)}. So the ${nounOf(action)} waits ${lengthInWords(wait)}${stop ? ", and any one signer can stop it" : ""}.`,
  };
}

const called = (person: Person) => (person.isMe ? "you" : person.name);
const whose = (person: Person) => (person.isMe ? "your" : `${person.name}'s`);
