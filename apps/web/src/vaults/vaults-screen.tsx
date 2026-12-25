import type { VaultSummary } from "@lionmouth/shared";
import { StrKey } from "@stellar/stellar-sdk";
import { type FormEvent, useRef, useState } from "react";
import { Link, useLocation } from "wouter";

import { useWallet } from "../account/use-wallet.ts";
import { ApiError } from "../data/api.ts";
import { useNewVault } from "../data/checks.ts";
import { type KeptSetup, setups } from "../data/keep.ts";
import { peopleIn, peopleOf } from "../data/people.ts";
import { useSetup, useWalletVaults } from "../data/queries.ts";
import { count, reasonOf, short } from "../data/words.ts";
import { SpotTheFalse } from "../practice/spot-the-false.tsx";
import { Header } from "../ui/header.tsx";
import { Hint } from "../ui/hint.tsx";
import { sized } from "../ui/money.tsx";
import { Needed } from "../ui/needed.tsx";
import { usePage } from "../ui/page.ts";
import { PagesNav } from "../ui/pages-nav.tsx";
import { Ring, Seats } from "../ui/ring.tsx";
import { vaultParts } from "../vault/question-parts.ts";
import { formatUnits } from "../vault/words.ts";
import { LookAround } from "./look-around.tsx";

/** Every vault this wallet signs for, and the ones still waiting for their signers. */
export function VaultsScreen() {
  const wallet = useWallet();
  const mine = useWalletVaults(wallet?.address ?? null);
  const [pending, setPending] = useState(setups.all);
  const heading = usePage("Your multisigs");
  const vaults = mine.data?.vaults ?? [];
  const listed = wallet && mine.isPending ? null : vaults.map(({ id }) => id);
  const toSign = vaults.reduce((sum, vault) => sum + vault.toSign, 0);
  const forget = (id: string) => {
    setups.forget(id);
    setPending(setups.all());
  };

  return (
    <>
      <Header>
        <PagesNav />
      </Header>
      <main>
        <div className="top">
          <h1 ref={heading} tabIndex={-1}>
            {toSign > 0
              ? `${count(toSign)} ${toSign === 1 ? "request needs" : "requests need"} your signature`
              : "Your multisigs"}
          </h1>
          <Link href="/new" className="btn">
            Create a multisig
          </Link>
        </div>

        {!wallet && <p className="soft lead">Connect your wallet to see the ones you sign for.</p>}
        {mine.error && (
          <p className="note bad">
            <span>{reasonOf(mine.error)}</span>
            <button type="button" className="btn slim" onClick={() => void mine.refetch()}>
              Try again
            </button>
          </p>
        )}
        {wallet && mine.isPending && (
          <p className="loading" role="status">
            Looking for your multisigs
          </p>
        )}

        <section className="vaults">
          {vaults.map((vault) => (
            <VaultCard key={vault.id} vault={vault} wallet={wallet!.address} />
          ))}
          {pending.map((setup) => (
            <SetupCard
              key={setup.id}
              kept={setup}
              listed={listed}
              onForget={() => forget(setup.id)}
            />
          ))}
        </section>

        {/* The styles only show a "none" when there isn't a single card above. */}
        {wallet && mine.data && (
          <div className="none">
            <p className="soft">
              You aren't in any yet. If someone invited you, open the link they sent.
            </p>
            <SpotTheFalse />
          </div>
        )}
        {!wallet && pending.length === 0 && <LookAround />}
        <OpenByAddress />
      </main>
    </>
  );
}

function VaultCard({ vault, wallet }: { vault: VaultSummary; wallet: string }) {
  const people = peopleOf(vault.signers, wallet);
  const news = [
    vault.toSign > 0 && `${vault.toSign} to sign`,
    vault.waiting > 0 && `${vault.waiting} waiting`,
  ].filter((line) => line !== false);
  return (
    <Link href={`/v/${vault.id}`} className="card">
      <Ring
        parts={vaultParts(vault.id, people, true)}
        count={people.length}
        seats={<Seats people={people} standing={() => "plain"} />}
      >
        <Needed needed={vault.needed} of={people.length} />
      </Ring>
      <div>
        <h2>{vault.name}</h2>
        <p className="mono soft small">{short(vault.id)}</p>
        <p className={news.length > 0 ? "tally" : "soft"}>
          {news.length > 0 ? news.join(", ") : "Nothing to sign"}
        </p>
        <p className="held start">
          {vault.assets.map(({ code, balance, decimals }) => (
            <span key={code}>
              <b>{balance === null ? "Unknown" : formatUnits(balance, decimals)}</b> {code}
            </span>
          ))}
        </p>
      </div>
    </Link>
  );
}

interface SetupCardProps {
  kept: KeptSetup;
  /** The vaults that have a card of their own already. Null while nobody knows yet. */
  listed: readonly string[] | null;
  onForget: () => void;
}

/** A vault that is waiting for its signers, or that this wallet set up without being one. */
function SetupCard({ kept, listed, onForget }: SetupCardProps) {
  const wallet = useWallet();
  const { data: setup, error } = useSetup(kept.id);
  const { data: flaw } = useNewVault(setup);
  const gone = error instanceof ApiError && error.code === "NoSetup";
  if (gone) {
    return (
      <div className="card gone">
        <div>
          <h2>{kept.name}</h2>
          <p className="soft">It was cancelled, or nobody finished it in time.</p>
          <button type="button" className="link" onClick={onForget}>
            Remove it from this list
          </button>
        </div>
      </div>
    );
  }
  if (!setup) return null;
  const people = peopleIn(setup.seats, wallet?.address ?? null);
  if (setup.vault && !flaw) {
    const isMine = kept.ownerCode !== null || people.some(({ isMe }) => isMe);
    if (!isMine || !listed || listed.includes(setup.vault)) return null;
  }
  const joined = people.filter((person) => person.wallet !== null).length;
  return (
    // Its page checks the new vault before it leads there.
    <Link href={`/join/${kept.id}`} className="card">
      <Ring
        parts={vaultParts(kept.id, people, false)}
        count={people.length}
        seats={
          <Seats
            people={people}
            standing={(person) => (person.wallet ? "signed" : "absent")}
            words={(person) => (person.wallet ? "Joined" : "Not here yet")}
          />
        }
      >
        <span className="num" style={sized(6)}>
          {joined} of {people.length}
        </span>
        <span className="cap">have joined</span>
      </Ring>
      <div>
        <h2>{setup.terms.name}</h2>
        <p className="tally">
          {setup.vault
            ? flaw
              ? "Don't use this multisig"
              : "Ready to use"
            : setup.creating
              ? "Being created"
              : joined < people.length
                ? `Waiting for ${count(people.length - joined).toLowerCase()} more to join`
                : kept.ownerCode
                  ? "Ready to be created"
                  : "Everyone is in"}
        </p>
      </div>
    </Link>
  );
}

function OpenByAddress() {
  const [, go] = useLocation();
  const [address, setAddress] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const id = address.trim();
    // Nothing typed yet is no mistake.
    if (!id) field.current?.focus();
    else if (StrKey.isValidContract(id)) go(`/v/${id}`);
    else
      setHint("That isn't a multisig's address. It starts with C and has 56 letters and digits.");
  };
  return (
    <form className="field open-by" onSubmit={submit} noValidate>
      <label htmlFor="vault-address">Open a multisig by its address</label>
      <div className="row tight">
        <input
          id="vault-address"
          ref={field}
          className="box mono"
          placeholder="C…"
          autoComplete="off"
          spellCheck={false}
          value={address}
          onChange={(event) => {
            setAddress(event.target.value);
            setHint(null);
          }}
        />
        <button className="btn line slim">Open</button>
      </div>
      <Hint>{hint}</Hint>
    </form>
  );
}
