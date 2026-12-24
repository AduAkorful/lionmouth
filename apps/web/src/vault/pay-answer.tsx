/** The part of an answer that pays someone: who, and how much. */
import { formatAmount, parseAmount } from "@lionmouth/shared";
import { useEffect, useState } from "react";

import { draft as drafts } from "../data/keep.ts";
import { short } from "../data/words.ts";
import { amountHint, AmountInput, finished } from "../ui/amount-input.tsx";
import { Face } from "../ui/face.tsx";
import type { Answering, Flaw } from "./answering.ts";
import { useVaultHere } from "./vault-context.tsx";

interface Paying {
  payee: string;
  asset: string;
  amount: string;
}

const AMOUNT = "pay-amount";
const PAYEE = "pay-payee";

export function usePayAnswer(key: string) {
  const { vault } = useVaultHere();
  const [paying, setPaying] = useState<Paying>(() => {
    const { payee = "", asset = "", amount = "" } = drafts.read<Partial<Paying>>(key, {});
    const known = vault.assets.some(({ code }) => code === asset);
    return { payee, asset: known ? asset : vault.assets[0]!.code, amount };
  });
  useEffect(() => drafts.write(key, paying), [key, paying]);

  const asset = vault.assets.find(({ code }) => code === paying.asset)!;
  const units = parseAmount(finished(paying.amount), asset.decimals);
  const amount = units === null ? "" : formatAmount(units, asset.decimals);
  const answering: Answering = {
    draft: {
      text: paying.payee || amount ? JSON.stringify([paying.payee, paying.asset, amount]) : "",
      complete: paying.payee !== "" && amount !== "",
    },
    read() {
      if (units === null) return { field: AMOUNT, says: amountHint(paying.amount) };
      if (!paying.payee) return { field: PAYEE, says: "Pick who gets paid first." };
      return {
        tag: "Pay",
        values: [{ payee: paying.payee, asset: paying.asset, amount: units }],
      };
    },
    note:
      units !== null && asset.balance !== null && units > BigInt(asset.balance)
        ? "The multisig holds less than that right now."
        : null,
    forget: () => drafts.write(key, null),
  };
  return { ...answering, paying, asset, setPaying };
}

interface PayProps {
  pay: ReturnType<typeof usePayAnswer>;
  /** What was wrong at the last try. */
  flaw: Flaw | null;
  onFlaw: (flaw: Flaw | null) => void;
  hint: string;
}

/** The amount, in the middle of the ring. */
export function PayMouth({ pay: { paying, asset, setPaying }, flaw, onFlaw, hint }: PayProps) {
  const { vault } = useVaultHere();
  const change = (part: Partial<Paying>) => {
    setPaying({ ...paying, ...part });
    onFlaw(null);
  };
  return (
    <>
      <AmountInput
        big
        id={AMOUNT}
        label="Amount"
        value={paying.amount}
        decimals={asset.decimals}
        onChange={(amount) => change({ amount })}
        onRefuse={(says) => onFlaw({ field: AMOUNT, says })}
        wrong={flaw?.field === AMOUNT ? hint : undefined}
      />
      {vault.assets.length > 1 ? (
        <select
          aria-label="Currency"
          value={paying.asset}
          onChange={(event) => change({ asset: event.target.value })}
        >
          {vault.assets.map(({ code }) => (
            <option key={code}>{code}</option>
          ))}
        </select>
      ) : (
        <span className="cap">{asset.code}</span>
      )}
    </>
  );
}

export function PayFields({ pay: { paying, setPaying }, flaw, onFlaw, hint }: PayProps) {
  const { vault } = useVaultHere();
  return (
    <fieldset aria-describedby={flaw?.field === PAYEE ? hint : undefined}>
      <legend>Who gets paid?</legend>
      {vault.payees.map(({ name, wallet }, index) => (
        <label className="pick" key={wallet + name}>
          <input
            id={index === 0 ? PAYEE : undefined}
            type="radio"
            name="payee"
            value={name}
            checked={paying.payee === name}
            onChange={() => {
              setPaying({ ...paying, payee: name });
              onFlaw(null);
            }}
          />
          <b>{name}</b>
          <span className="mono soft key">
            <Face of={wallet} />
            {short(wallet)}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
