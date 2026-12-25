import { ASSETS, EXAMPLE_POOL, LIMITS } from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { reasonOf } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Hint } from "../ui/hint.tsx";
import { ContractCheck, PayeeCheck } from "../ui/place-check.tsx";
import { Slowly } from "../ui/slowly.tsx";
import { makeTestPayee } from "../wallet/index.ts";
import { fieldOf, isEmpty, person, type PersonDraft, type VaultDraft } from "./draft.ts";
import { Field, type FieldStepProps } from "./step.tsx";

/** The assets it holds, everyone it can pay, and the contracts it can call. */
export function MoneyStep({ draft, onChange, wrong }: FieldStepProps) {
  const { assets, payees, contracts } = draft;
  const makePayee = useMutation({
    mutationFn: () => makeTestPayee(assets),
    // It takes a few seconds, and people go on typing meanwhile.
    onSuccess: (wallet) => onChange((now) => withExample(now, "payees", TEST_PAYEES, wallet)),
  });
  const hasPool = contracts.some(({ wallet }) => wallet.trim() === EXAMPLE_POOL);
  return (
    <>
      <p>
        Payees and contracts can wait. The signers can add and remove them later, if enough of them
        agree.
      </p>
      <fieldset>
        <legend>The money it holds</legend>
        {ASSETS.map(({ code }) => (
          <label className="pick" key={code}>
            <input
              type="checkbox"
              checked={assets.includes(code)}
              onChange={(event) =>
                onChange({
                  ...draft,
                  assets: ASSETS.map((asset) => asset.code as string).filter((other) =>
                    other === code ? event.target.checked : assets.includes(other),
                  ),
                })
              }
            />
            <b>{code}</b>
          </label>
        ))}
      </fieldset>
      <Lines
        list="payees"
        title="Who it can pay"
        about="Payments can only go to these addresses."
        add={payees.length === 0 ? "Add a payee" : "Add another payee"}
        lines={payees}
        onChange={(payees) => onChange({ ...draft, payees })}
        example={
          <Button className="link" busy={makePayee.isPending} onClick={() => makePayee.mutate()}>
            {makePayee.isPending ? "Making it" : "Make a test payee"}
          </Button>
        }
        busy={makePayee.isPending && <Slowly />}
        problem={makePayee.error && reasonOf(makePayee.error)}
        done={makePayee.isSuccess && "A test payee was added to the list."}
      >
        {(payee, index) => (
          <LineFields
            {...{ index, wrong }}
            line={payee}
            list="payees"
            what="payee"
            placeholder="Such as Acme"
            starts="Starts with G or C"
            {...editing(payees, payee, (payees) => onChange({ ...draft, payees }))}
          >
            <PayeeCheck address={payee.wallet.trim()} assets={assets} />
          </LineFields>
        )}
      </Lines>
      <Lines
        list="contracts"
        title="Contracts it can call"
        about="For a multisig that runs something, such as the admin of a contract. It can call any function of these, and each signer fills in the call alone."
        add={contracts.length === 0 ? "Add a contract" : "Add another contract"}
        lines={contracts}
        onChange={(contracts) => onChange({ ...draft, contracts })}
        example={
          !hasPool && (
            <button
              type="button"
              className="link"
              onClick={() =>
                onChange((now) => withExample(now, "contracts", TEST_CONTRACTS, EXAMPLE_POOL))
              }
            >
              Add a test contract
            </button>
          )
        }
      >
        {(contract, index) => (
          <LineFields
            {...{ index, wrong }}
            line={contract}
            list="contracts"
            what="contract"
            placeholder="Such as Pool"
            starts="Starts with C"
            {...editing(contracts, contract, (contracts) => onChange({ ...draft, contracts }))}
          >
            <ContractCheck address={contract.wallet.trim()} />
          </LineFields>
        )}
      </Lines>
    </>
  );
}

const TEST_PAYEES = ["Acme", "Volta Power", "Osu Landlord"];
const TEST_CONTRACTS = ["Pool", "Test pool"];

type List = "payees" | "contracts";

const editing = (
  lines: readonly PersonDraft[],
  line: PersonDraft,
  onChange: (lines: PersonDraft[]) => void,
) => ({
  onChange: (next: PersonDraft) =>
    onChange(lines.map((one) => (one.key === line.key ? next : one))),
  onRemove: () => onChange(lines.filter((one) => one.key !== line.key)),
});

/** Adds a line to try things with, in place of lines that are still empty. */
function withExample(
  draft: VaultDraft,
  list: List,
  names: readonly string[],
  address: string,
): VaultDraft {
  const filled = draft[list].filter((line) => !isEmpty(line));
  if (filled.length >= LIMITS[list].max) return draft;
  // No contract can have the name of a payee either.
  const taken = new Set(
    [...draft.payees, ...draft.contracts].map(({ name }) => name.trim().toLowerCase()),
  );
  const name = names.find((name) => !taken.has(name.toLowerCase()));
  const line = person(name ?? `${names[0]} ${filled.length + 1}`, address);
  return { ...draft, [list]: [...filled, line] };
}

interface LinesProps {
  list: List;
  title: string;
  about: string;
  /** What the button for another line says. */
  add: string;
  lines: readonly PersonDraft[];
  onChange: (lines: PersonDraft[]) => void;
  /** Makes one up, for whoever only wants to look around. */
  example: ReactNode;
  /** What to say while it is being made. */
  busy?: ReactNode;
  problem?: string | null;
  /** Said to whoever can't see the new line appear. */
  done?: string | false;
  children: (line: PersonDraft, index: number) => ReactNode;
}

function Lines(props: LinesProps) {
  const { list, title, about, add, lines, onChange, example, busy, problem, done, children } =
    props;
  return (
    <fieldset>
      <legend>{title}</legend>
      <p className="small soft">{about}</p>
      {lines.length > 0 && (
        <div className="people">
          {lines.map((line, index) => (
            <div key={line.key} className="person">
              {children(line, index)}
            </div>
          ))}
        </div>
      )}
      {lines.length < LIMITS[list].max && (
        <div className="row">
          <button
            type="button"
            className="link"
            onClick={() => {
              onChange([...lines, person()]);
              // The new line isn't on the page yet.
              setTimeout(() =>
                document.getElementById(fieldOf(list, lines.length, "name"))?.focus(),
              );
            }}
          >
            {add}
          </button>
          {example}
          <span className="small soft" role="status">
            {busy}
          </span>
        </div>
      )}
      {problem && <Hint>{problem}</Hint>}
      <p className="hidden" role="status">
        {done}
      </p>
    </fieldset>
  );
}

interface LineProps {
  line: PersonDraft;
  index: number;
  list: List;
  what: string;
  placeholder: string;
  /** What its address starts with. */
  starts: string;
  wrong: string | null;
  onChange: (line: PersonDraft) => void;
  onRemove: () => void;
  /** What Stellar says about the address. */
  children: ReactNode;
}

function LineFields(props: LineProps) {
  const { line, index, list, what, placeholder, starts, wrong, onChange, onRemove } = props;
  const called = line.name.trim() || `${what} ${index + 1}`;
  return (
    <>
      <Field
        id={fieldOf(list, index, "name")}
        label={`${what[0]!.toUpperCase()}${what.slice(1)} ${index + 1}`}
        placeholder={placeholder}
        value={line.name}
        wrong={wrong}
        onChange={(name) => onChange({ ...line, name })}
      />
      <button
        type="button"
        className="link small soft"
        aria-label={`Remove ${called}`}
        onClick={onRemove}
      >
        Remove
      </button>
      <Field
        address
        id={fieldOf(list, index, "address")}
        label={`Stellar address of ${called}`}
        placeholder={starts}
        value={line.wallet}
        wrong={wrong}
        onChange={(wallet) => onChange({ ...line, wallet })}
        className="wide"
      />
      {props.children}
    </>
  );
}
