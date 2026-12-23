import type { VaultView } from "@lionmouth/shared";
import { Link } from "wouter";

import { useInterface } from "../calls/interface.ts";
import { useReception } from "../data/reception.ts";
import { dateOf } from "../data/time.ts";
import { explorer, list, moneyOf, reasonOf, short } from "../data/words.ts";
import { CopyButton } from "../ui/copy.tsx";
import { Face } from "../ui/face.tsx";
import { usePage } from "../ui/page.ts";
import { useVaultHere } from "./vault-context.tsx";
import { changedAt } from "./words.ts";

/** What the page is called depends on what is on it. */
export const nameOfAllowed = ({ payees, contracts }: VaultView): string =>
  contracts.length === 0 ? "Payees" : payees.length === 0 ? "Contracts" : "Allowlist";

/** Everyone the vault can pay, and every contract it can call. */
export function AllowedScreen() {
  const { vault } = useVaultHere();
  const { payees, contracts } = vault;
  const name = nameOfAllowed(vault);
  const both = payees.length > 0 && contracts.length > 0;
  const heading = usePage(name);
  return (
    <main className="page">
      <h1 ref={heading} tabIndex={-1}>
        {name}
      </h1>
      <p className="soft wide">
        {both
          ? "The vault can only pay the people and call the contracts on this list."
          : contracts.length > 0
            ? "The vault can only call the contracts on this list, and any function of theirs."
            : "Money can only go to someone on this list."}{" "}
        It was agreed when the vault was created and can't be changed yet. To add someone or
        something, <Link href="~/new">create a new vault</Link>.
      </p>
      {payees.length > 0 && (
        <section className="ledger">
          {both && <h2>Payees</h2>}
          {payees.map((payee) => (
            <PayeeRow key={payee.wallet + payee.name} {...payee} />
          ))}
        </section>
      )}
      {contracts.length > 0 && (
        <section className="ledger">
          {both && <h2>Contracts</h2>}
          {contracts.map((contract) => (
            <ContractRow key={contract.address} {...contract} />
          ))}
          <p className="small soft wide below">
            Whoever runs a contract may be able to change its code. A vault's own code never
            changes.
          </p>
        </section>
      )}
    </main>
  );
}

function PayeeRow({ name, wallet }: { name: string; wallet: string }) {
  const { vault } = useVaultHere();
  const paid = vault.questions.flatMap((question) => {
    const { status, action } = question;
    return status === "done" && action?.kind === "pay" && action.payee === name
      ? [{ money: moneyOf(action, vault.assets), at: changedAt(question) }]
      : [];
  });
  const latest = paid[0];
  const { closed, unused } = useReception(
    wallet,
    vault.assets.map(({ code }) => code),
  );
  return (
    <div className="item plain">
      <b>{name}</b>
      <span className="mono soft key">
        <Face of={wallet} />
        {short(wallet)}
      </span>
      <span className={closed.length > 0 ? "hint" : "soft"}>
        {closed.length > 0
          ? `Can't receive ${list(closed)} yet`
          : latest
            ? `Last paid ${latest.money} on ${dateOf(latest.at)}`
            : unused
              ? "Nobody has used this address yet"
              : "Not paid yet"}
      </span>
      <CopyButton text={wallet} of={name}>
        Copy address
      </CopyButton>
    </div>
  );
}

function ContractRow({ name, address }: { name: string; address: string }) {
  const { vault } = useVaultHere();
  const { data, error } = useInterface(address);
  const called = vault.questions.flatMap((question) => {
    const { status, action } = question;
    return status === "done" && action?.kind === "call" && action.contract === name
      ? [{ what: action.function, at: changedAt(question) }]
      : [];
  });
  const latest = called[0];
  const count = data?.functions.length;
  return (
    <div className="item plain">
      <b>{name}</b>
      <span className="mono soft key">
        <Face of={address} />
        <a href={explorer.contract(address)} target="_blank" rel="noreferrer">
          {short(address)}
        </a>
      </span>
      <span className={error ? "hint" : "soft whole"}>
        {error
          ? reasonOf(error)
          : latest
            ? `Last called ${latest.what} on ${dateOf(latest.at)}`
            : count === undefined
              ? "Not called yet"
              : `Not called yet. It has ${count === 1 ? "one function" : `${count} functions`}`}
      </span>
      <CopyButton text={address} of={name}>
        Copy address
      </CopyButton>
    </div>
  );
}
