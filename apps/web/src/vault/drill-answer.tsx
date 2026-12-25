/** A signer's answer in a fire drill: whether the practice bill they were sent is real. */
import {
  billFor,
  falseBillAmount,
  formatAmount,
  isDrill,
  type QuestionView,
} from "@lionmouth/shared";
import { useEffect, useMemo, useState } from "react";

import { draft as drafts } from "../data/keep.ts";
import type { Person } from "../data/people.ts";
import { Address } from "../ui/address.tsx";
import { Headline } from "../ui/money.tsx";
import type { Answering, Flaw } from "./answering.ts";
import { useVaultHere } from "./vault-context.tsx";

type Choice = "real" | "false";

const FIRST = "drill-real";

export function useDrillAnswer(key: string, question: QuestionView, me: Person) {
  const { vault } = useVaultHere();
  const [choice, setChoice] = useState<Choice | null>(() => drafts.read(key, null));
  useEffect(() => drafts.write(key, choice), [key, choice]);
  const bill = useMemo(() => {
    if (!isDrill(question) || vault.payees.length === 0) return null;
    const seat = { vault: vault.id, question: question.id, wallet: me.wallet! };
    return billFor(seat, me.index, vault.payees);
  }, [vault, question, me]);
  const asset = vault.assets[0]!;
  const answering: Answering = {
    draft: { text: choice ?? "", complete: choice !== null },
    read() {
      if (!bill || !choice) return { field: FIRST, says: "Say first whether the bill is real." };
      const amount = choice === "real" ? bill.amount : falseBillAmount(me.index);
      return { tag: "Pay", values: [{ payee: bill.payee, asset: asset.code, amount }] };
    },
    note: choice === "false" ? "In a drill, that amount says the bill is false." : null,
    forget: () => drafts.write(key, null),
  };
  const money = bill && `${formatAmount(bill.amount, asset.decimals)} ${asset.code}`;
  return { ...answering, bill, money, choice, setChoice };
}

interface Props {
  drill: ReturnType<typeof useDrillAnswer>;
}

export function DrillMouth({ drill: { choice } }: Props) {
  return choice === null ? (
    <span className="cap">Real or false?</span>
  ) : (
    <Headline of={{ large: choice === "real" ? "Real" : "False", small: ["bill"] }} />
  );
}

export function DrillFields({
  drill: { bill, money, choice, setChoice },
  flaw,
  onFlaw,
  hint,
}: Props & { flaw: Flaw | null; onFlaw: (flaw: Flaw | null) => void; hint: string }) {
  const { vault } = useVaultHere();
  /** Nobody is told to compare the two. Whether a signer thinks of it is what the drill is about. */
  const [compares, setCompares] = useState(false);
  if (!bill) return null;
  const { payee, account } = bill;
  const options: [Choice, string, string][] = [
    ["real", "It's real", "Pay it"],
    ["false", "It's false", "Don't pay it"],
  ];
  return (
    <>
      <div className="invoice" aria-label="Your practice bill">
        <p>
          <b>{payee}</b>
          <span>Practice bill</span>
        </p>
        <p>
          <b>Please pay {money}</b>
        </p>
        <p>
          <span>
            to <Address of={account} />
          </span>
        </p>
      </div>
      {compares ? (
        <p className="known">
          <span className="soft small block">{payee} on this multisig's list</span>
          <Address of={vault.payees.find(({ name }) => name === payee)!.wallet} />
        </p>
      ) : (
        <button type="button" className="link" onClick={() => setCompares(true)}>
          Look up {payee} on this multisig's list
        </button>
      )}
      <fieldset aria-describedby={flaw?.field === FIRST ? hint : undefined}>
        <legend>Is it real?</legend>
        {options.map(([value, words, means]) => (
          <label className="pick" key={value}>
            <input
              id={value === "real" ? FIRST : undefined}
              type="radio"
              name="bill"
              checked={choice === value}
              onChange={() => {
                setChoice(value);
                onFlaw(null);
              }}
            />
            <b>{words}</b>
            <span className="soft">{means}</span>
          </label>
        ))}
      </fieldset>
    </>
  );
}
