/** The part of an answer that calls a contract: which function, with which values. */
import {
  type Action,
  flawInAction,
  formatAmount,
  isSpending,
  parseAmount,
  sayCall,
  type VaultView,
  viewAction,
} from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { ContractFunction } from "../calls/fields.ts";
import { type Interface, useInterface } from "../calls/interface.ts";
import { sayTaken, type Taken, tryOut } from "../calls/trial.ts";
import { ValueFields } from "../calls/value-fields.tsx";
import { blank, type Filled, fits, NotFilled, toArguments } from "../calls/values.ts";
import { draft as drafts } from "../data/keep.ts";
import { list, reasonOf, short } from "../data/words.ts";
import { amountHint, AmountInput, finished } from "../ui/amount-input.tsx";
import { Button } from "../ui/button.tsx";
import { Headline } from "../ui/money.tsx";
import { headlineOf, namesOf } from "./action.ts";
import { type Answering, type Flaw, isFlaw } from "./answering.ts";
import { useVaultHere } from "./vault-context.tsx";

/** Money that a signer says will leave the vault during the call. */
interface Leaving {
  amount: string;
  asset: string;
  to: string;
}

interface Calling {
  /** The contract's name in the vault. */
  contract: string;
  function: string;
  values: Filled[];
  money: Leaving[];
}

type Contract = VaultView["contracts"][number];

const CONTRACT = "call-contract";
const FUNCTION = "call-function";
const VALUE = "call-value";
const MONEY = "call-money";

const BLANK: Calling = { contract: "", function: "", values: [], money: [] };

export function useCallAnswer(key: string) {
  const { vault } = useVaultHere();
  const [calling, setCalling] = useState<Calling>(() => {
    const kept = { ...BLANK, ...drafts.read<Partial<Calling>>(key, {}) };
    const known = vault.contracts.some(({ name }) => name === kept.contract);
    const only = vault.contracts.length === 1 ? vault.contracts[0]!.name : "";
    return known ? kept : { ...BLANK, contract: only };
  });
  useEffect(() => drafts.write(key, calling), [key, calling]);

  const contract = vault.contracts.find(({ name }) => name === calling.contract) ?? null;
  const reading = useInterface(contract?.address ?? null);
  const functions = contract ? callable(reading.data, contract, vault) : [];
  const called = functions.find(({ name }) => name === calling.function) ?? null;
  // What was typed before may not fit a function that has changed since.
  const values = (called?.inputs ?? []).map(({ field }, index) => {
    const kept = calling.values[index];
    return fits(field, kept) ? kept : blank(field);
  });
  const read = () => readCall(vault, contract, called, values, calling.money);
  const now = read();
  const answering: Answering = {
    draft: {
      text: called ? JSON.stringify([calling.contract, called.name, values, calling.money]) : "",
      complete: !isFlaw(now),
    },
    read,
    note: null,
    forget: () => drafts.write(key, null),
  };
  return { ...answering, calling, setCalling, contract, reading, functions, called, values };
}

type CallAnswer = ReturnType<typeof useCallAnswer>;

/** What a signer can choose from. Taking the vault's own money is what payments are for. */
function callable(found: Interface | undefined, { address }: Contract, vault: VaultView) {
  return (found?.functions ?? [])
    .filter(({ name }) => !isSpending(vault, address, name))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The whole call, or the first thing that is missing or that the vault wouldn't take. */
function readCall(
  vault: VaultView,
  contract: Contract | null,
  called: ContractFunction | null,
  values: readonly Filled[],
  leaving: readonly Leaving[],
): Action | Flaw {
  if (!contract) return { field: CONTRACT, says: "Pick a contract first." };
  if (!called) return { field: FUNCTION, says: "Pick what it should do first." };
  const money = [];
  for (const [index, { amount, asset: code, to }] of leaving.entries()) {
    const asset = vault.assets.find((asset) => asset.code === code);
    const units = asset ? parseAmount(finished(amount), asset.decimals) : null;
    if (units === null) return { field: `${MONEY}.${index}`, says: amountHint(amount) };
    if (!to) return { field: `${MONEY}.${index}.to`, says: `Pick who gets the ${code}.` };
    money.push({ payee: to, asset: code, amount: units });
  }
  try {
    const args = toArguments(called.inputs, values, vault.assets);
    const names = called.inputs.map(({ name }) => name);
    sayCall(called.name, names, args);
    const call = { contract: contract.name, function: called.name, names, args, money };
    const action: Action = { tag: "Call", values: [call] };
    const says = flawInAction({ settings: vault, payees: vault.payees }, action);
    return says ? { field: null, says } : action;
  } catch (error) {
    if (error instanceof NotFilled) {
      return { field: [VALUE, ...error.at].join("."), says: error.message };
    }
    if (error instanceof RangeError) return { field: null, says: error.message };
    throw error;
  }
}

/** What the call comes down to, in the middle of the ring. */
export function CallMouth({ call: { read, contract, called } }: { call: CallAnswer }) {
  const { vault } = useVaultHere();
  const action = read();
  if (!isFlaw(action)) return <Headline of={headlineOf(viewAction(action), vault)} />;
  return (
    <span className="cap">
      {called ? called.name : "What should be called?"}
      {called && (
        <>
          <br />
          {contract?.name}
        </>
      )}
    </span>
  );
}

interface CallProps {
  call: CallAnswer;
  /** What was wrong at the last try. */
  flaw: Flaw | null;
  onFlaw: (flaw: Flaw | null) => void;
  hint: string;
}

export function CallFields({ call, flaw, onFlaw, hint }: CallProps) {
  const { vault } = useVaultHere();
  const { calling, setCalling, contract, reading, functions, called, values } = call;
  const wrong = flaw?.field ? { field: flaw.field, hint } : null;
  const change = (part: Partial<Calling>) => {
    setCalling({ ...calling, values, ...part });
    onFlaw(null);
  };
  const choose = (name: string) => {
    const inputs = functions.find((one) => one.name === name)?.inputs ?? [];
    change({ function: name, values: inputs.map(({ field }) => blank(field)), money: [] });
  };
  return (
    <>
      {vault.contracts.length > 1 && (
        <fieldset aria-describedby={wrong?.field === CONTRACT ? hint : undefined}>
          <legend>Which contract?</legend>
          {vault.contracts.map(({ name, address }, index) => (
            <label className="pick" key={address}>
              <input
                id={index === 0 ? CONTRACT : undefined}
                type="radio"
                name="contract"
                checked={calling.contract === name}
                onChange={() => {
                  setCalling({ ...BLANK, contract: name });
                  onFlaw(null);
                }}
              />
              <b>{name}</b>
              <span className="mono soft">{short(address)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {contract && reading.isPending && (
        <p className="soft" role="status">
          Reading what {contract.name} can do.
        </p>
      )}
      {contract && reading.error && (
        <div className="note bad">
          <span>
            {contract.name} can't be read. {reasonOf(reading.error)}
          </span>
          <button type="button" className="link" onClick={() => void reading.refetch()}>
            Try again
          </button>
        </div>
      )}
      {contract && reading.data && (
        <div className="field">
          <label htmlFor={FUNCTION}>What should {contract.name} do?</label>
          <select
            id={FUNCTION}
            className={wrong?.field === FUNCTION ? "box wrong" : "box"}
            aria-describedby={wrong?.field === FUNCTION ? hint : undefined}
            value={called?.name ?? ""}
            onChange={(event) => choose(event.target.value)}
          >
            <option value="">Pick a function</option>
            {functions.map(({ name }) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          {called?.about && <p className="small soft">{called.about}</p>}
        </div>
      )}
      {called && (
        <>
          <ValueFields
            // Another function starts with fields of its own.
            key={called.name}
            id={VALUE}
            parts={called.inputs}
            filled={values}
            onChange={(values) => change({ values })}
            info={{ known: namesOf(vault), wrong }}
          />
          <MoneyOut {...{ calling, change, flaw, onFlaw, hint }} />
          <TryOut call={call} onAdd={(money) => change({ money })} onFlaw={onFlaw} />
        </>
      )}
    </>
  );
}

interface MoneyProps extends Omit<CallProps, "call"> {
  calling: Calling;
  change: (part: Partial<Calling>) => void;
}

/** The only money that the vault lets go of during the call. */
function MoneyOut({ calling: { money }, change, flaw, onFlaw, hint }: MoneyProps) {
  const { vault } = useVaultHere();
  const set = (at: number, part: Partial<Leaving>) =>
    change({ money: money.map((one, index) => (index === at ? { ...one, ...part } : one)) });
  const takers = [...vault.contracts, ...vault.payees].map(({ name }) => name);
  return (
    <fieldset className="money">
      <legend>Does money leave the vault?</legend>
      <p className="small soft">
        {money.length === 0
          ? "Not in this call. If it does, name it here, or the vault won't let it go."
          : "The vault lets exactly this go, and nothing else."}
      </p>
      {money.map(({ amount, asset: code, to }, index) => {
        const id = `${MONEY}.${index}`;
        const asset = vault.assets.find((asset) => asset.code === code) ?? vault.assets[0]!;
        return (
          <div className="leaving" key={index}>
            <AmountInput
              id={id}
              label="Amount that leaves"
              value={amount}
              decimals={asset.decimals}
              onChange={(amount) => set(index, { amount })}
              onRefuse={(says) => onFlaw({ field: id, says })}
              wrong={flaw?.field === id ? hint : undefined}
            />
            <select
              className="box"
              aria-label="Asset"
              value={code}
              onChange={(event) => set(index, { asset: event.target.value })}
            >
              {vault.assets.map(({ code }) => (
                <option key={code}>{code}</option>
              ))}
            </select>
            <select
              id={`${id}.to`}
              className={flaw?.field === `${id}.to` ? "box wrong" : "box"}
              aria-label="Who gets it"
              value={to}
              onChange={(event) => set(index, { to: event.target.value })}
            >
              <option value="">Goes to</option>
              {takers.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <button
              type="button"
              className="link small soft"
              onClick={() => change({ money: money.filter((_, other) => other !== index) })}
            >
              Remove
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="link"
        onClick={() =>
          change({
            money: [
              ...money,
              {
                amount: "",
                asset: vault.assets[0]!.code,
                to: takers.length === 1 ? takers[0]! : "",
              },
            ],
          })
        }
      >
        {money.length === 0 ? "Name money that leaves" : "Name more"}
      </button>
    </fieldset>
  );
}

interface TryProps {
  call: CallAnswer;
  onAdd: (money: Leaving[]) => void;
  onFlaw: (flaw: Flaw | null) => void;
}

/** Lets a signer find out now whether the contract would take the call. */
function TryOut({ call, onAdd, onFlaw }: TryProps) {
  const { vault } = useVaultHere();
  const { contract, reading, draft, read } = call;
  const trial = useMutation({
    mutationFn: async () => {
      const action = read();
      if (isFlaw(action)) {
        onFlaw(action);
        return null;
      }
      if (action.tag !== "Call" || !contract || !reading.data) return null;
      const [{ function: name, args, money }] = action.values;
      const tried = await tryOut(vault.id, vault, contract, name, args, reading.data.errors);
      return { tried, money, of: draft.text };
    },
  });
  // What was found out only holds for the call that was tried.
  const found = trial.data?.of === draft.text ? trial.data : null;
  return (
    <div className="field">
      <div className="row">
        <Button className="btn line slim" busy={trial.isPending} onClick={() => trial.mutate()}>
          {trial.isPending ? "Trying it out" : "Try it out"}
        </Button>
        {!found && !trial.error && (
          <p className="small soft aside">
            This changes nothing. Only Stellar's public server sees what you try.
          </p>
        )}
      </div>
      <div role="status">
        {trial.error ? (
          <p className="hint">{reasonOf(trial.error)}</p>
        ) : (
          found && <Outcome {...found} onAdd={onAdd} />
        )}
      </div>
    </div>
  );
}

interface OutcomeProps {
  tried: Awaited<ReturnType<typeof tryOut>>;
  money: readonly { payee: string; asset: string; amount: bigint }[];
  onAdd: (money: Leaving[]) => void;
}

function Outcome({ tried, money, onAdd }: OutcomeProps) {
  const { vault } = useVaultHere();
  if (!tried.works) {
    return (
      <p className="note bad">
        <span>{tried.why}</span>
      </p>
    );
  }
  const nameOf = (address: string) =>
    [
      ...vault.contracts,
      ...vault.payees.map(({ name, wallet }) => ({ name, address: wallet })),
    ].find((one) => one.address === address)?.name;
  const decimalsOf = (code: string) =>
    vault.assets.find((asset) => asset.code === code)?.decimals ?? 0;
  const stranger = tried.takes.find(({ to }) => !nameOf(to));
  if (stranger) {
    return (
      <p className="note bad">
        <span>
          This would send {sayTaken(stranger, vault.assets)} to {short(stranger.to)}, which isn't on
          the vault's lists. So the vault would refuse it.
        </span>
      </p>
    );
  }
  const isNamed = ({ asset, amount, to }: Taken) =>
    money.some((one) => one.asset === asset && one.amount === amount && one.payee === nameOf(to));
  const say = (taken: Taken) => `${sayTaken(taken, vault.assets)} to ${nameOf(taken.to)}`;
  if (tried.takes.length !== money.length || !tried.takes.every(isNamed)) {
    return (
      <div className="note bad">
        <span>
          {tried.takes.length === 0
            ? "It works, but it takes no money from the vault. You named some."
            : `It works, but it takes ${list(tried.takes.map(say))} from the vault, and you ${money.length === 0 ? "didn't name any" : "named something else"}.`}
        </span>
        <button
          type="button"
          className="btn slim"
          onClick={() =>
            onAdd(
              tried.takes.map(({ asset, amount, to }) => ({
                // The box puts the commas in by itself.
                amount: formatAmount(amount, decimalsOf(asset)).replaceAll(",", ""),
                asset,
                to: nameOf(to)!,
              })),
            )
          }
        >
          Correct it
        </button>
      </div>
    );
  }
  return (
    <p className="note">
      <span>
        It works.{" "}
        {tried.takes.length === 0
          ? "It takes no money from the vault."
          : `It takes ${list(tried.takes.map(say))}.`}
      </span>
    </p>
  );
}
