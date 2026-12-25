import { type SetupView, writeJoin } from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";

import { useAccount } from "../account/account-context.tsx";
import { useWallet } from "../account/use-wallet.ts";
import { api, ApiError } from "../data/api.ts";
import { useForged, useNewVault } from "../data/checks.ts";
import { toHex } from "../data/hex.ts";
import { setups } from "../data/keep.ts";
import { peopleIn } from "../data/people.ts";
import { useSetup, useShowSetup } from "../data/queries.ts";
import { dateOf } from "../data/time.ts";
import { count, list, reasonOf, short } from "../data/words.ts";
import { RemindMe } from "../reminders/remind-me.tsx";
import { Button } from "../ui/button.tsx";
import { CopyButton } from "../ui/copy.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Face } from "../ui/face.tsx";
import { Header } from "../ui/header.tsx";
import { PagesNav } from "../ui/pages-nav.tsx";
import { KeyMark } from "../ui/key-mark.tsx";
import { Needed } from "../ui/needed.tsx";
import { Message } from "../ui/not-found.tsx";
import { usePage } from "../ui/page.ts";
import { QrCode } from "../ui/qr.tsx";
import { Ring, Seats } from "../ui/ring.tsx";
import { vaultParts } from "../vault/question-parts.ts";
import { current, makeTestWallet, type Wallet } from "../wallet/index.ts";
import { Hint } from "../ui/hint.tsx";
import { TermsTable } from "./terms-table.tsx";

/** Where the signers of a new vault read its terms and take their seats. */
export function JoinScreen({ id }: { id: string }) {
  const { data: setup, error, refetch } = useSetup(id);
  const gone = error instanceof ApiError && error.code === "NoSetup";
  if (setup && !gone) return <Setup setup={setup} offline={error !== null} />;
  return (
    <>
      <Header />
      {error ? (
        <Message
          title="This invite can't be shown"
          onRetry={
            error instanceof ApiError && error.code === "Offline" ? () => void refetch() : undefined
          }
        >
          {reasonOf(error)}
        </Message>
      ) : (
        <p className="loading" role="status">
          Reading the invite
        </p>
      )}
    </>
  );
}

function Setup({ setup, offline }: { setup: SetupView; offline: boolean }) {
  const { id, terms, seats, vault, creating } = setup;
  const wallet = useWallet();
  const people = peopleIn(seats, wallet?.address ?? null);
  const mine = people.find((person) => person.isMe) ?? null;
  const free = people.filter((person) => person.wallet === null);
  const ownerCode = setups.find(id)?.ownerCode ?? null;
  const { join, problem: joinProblem, busy } = useJoin(setup);
  const [wantsKey, setWantsKey] = useState(true);
  /** Whoever plays the others too gives them what they have themselves. */
  const quantumSafe = mine ? seats[mine.index]!.quantumSafe !== null : wantsKey;
  const { data: forged = [], error: unchecked, isPlaceholderData, isPending } = useForged(setup);
  /** Why the vault can't be created yet, or null if it can. */
  const missing =
    free.length > 0 || forged.length > 0
      ? "You can create the multisig once everyone has joined."
      : unchecked
        ? reasonOf(unchecked)
        : isPending || isPlaceholderData
          ? "Checking everyone's signatures."
          : null;
  useEffect(() => setups.keep({ id, name: terms.name, ownerCode: null }), [id, terms.name]);

  const title = vault
    ? `${terms.name} is ready`
    : creating
      ? "Your multisig is being created"
      : free.length === 0
        ? "Everyone is in"
        : mine
          ? `You're in. ${count(free.length)} to go`
          : ownerCode
            ? "Invite the signers"
            : `Join ${terms.name}`;
  // It starts at the top again for whoever just joined, but not each time someone else does.
  const heading = usePage(terms.name, `${mine?.index} ${vault}`);
  /** Someone who was sent the link, and hasn't taken a seat. They read the terms first. */
  const isJoining = !vault && !creating && !mine && !ownerCode && free.length > 0;

  return (
    <>
      <Header {...(mine && { colour: mine.colour })}>
        <PagesNav />
      </Header>
      {offline && !vault && (
        <p className="note bad slim" role="status">
          <span>
            The connection to Lionmouth was lost, so this may be out of date. Trying again.
          </span>
        </p>
      )}
      <main>
        <section className="one-request tall">
          <div className="words">
            <div className="title">
              <p className="soft">
                {title.includes(terms.name) ? "" : `${terms.name}, `}
                {terms.needed}-of-{seats.length} multisig
              </p>
              <h1 ref={heading} tabIndex={-1}>
                {title}
              </h1>
              <p className="hidden" role="status">
                {title}
              </p>
            </div>
            {vault ? (
              <Ready setup={setup} vault={vault} />
            ) : (
              <p>
                {creating
                  ? "This takes about 15 seconds. The page shows the multisig as soon as it is there."
                  : free.length === 0
                    ? ownerCode
                      ? "All the signers have signed the terms below. Create the multisig, and it is theirs."
                      : "All the signers have signed the terms below. Whoever sent you the link can create the multisig now."
                    : mine
                      ? `Waiting for ${list(free.map(({ name }) => name))}. They join with the same link.`
                      : ownerCode
                        ? "Send everyone the link. Each signer picks their own name and signs the terms with their own wallet. If you are one of them, join below too."
                        : `You're asked to be one of ${seats.length} signers. Each time something should happen, every signer writes down what exactly, without seeing the others.`}
              </p>
            )}
            {forged.length > 0 && (
              <p className="note bad" role="alert">
                <span>
                  <b>Don't go on.</b> The signature of {list(forged)} isn't right, so they may not
                  have joined at all.
                </span>
              </p>
            )}
            {!isJoining && !vault && free.length > 0 && <Invite id={id} />}
            {mine && !creating && (
              <RemindMe
                wallet={mine.wallet!}
                why="Lionmouth can tell you on this device when something needs your answer, or can still be stopped."
              />
            )}
            {isJoining && (
              <>
                <h2>What everyone agrees to</h2>
                <TermsTable terms={terms} signers={false} />
                <h2>Which one are you?</h2>
                <p className="soft">
                  Your wallet signs one sentence to prove that it's you. It moves no money.
                </p>
              </>
            )}
            {!mine && !vault && !creating && free.length > 0 && (
              <label className="pick lone">
                <input
                  type="checkbox"
                  checked={wantsKey}
                  onChange={(event) => setWantsKey(event.target.checked)}
                />
                <span>
                  <b>Join with a quantum-safe key too</b>
                  <span className="soft small block">
                    Your wallet makes it by signing one more sentence. Your answers then need both
                    signatures.
                  </span>
                </span>
              </label>
            )}
            <table className="lines seats">
              <caption className="hidden">The signers</caption>
              <tbody>
                {people.map((person) => (
                  <tr key={person.index}>
                    <th scope="row">
                      <span className="who">
                        <Face of={person.wallet ?? person.name} colour={person.colour} />
                        <span>{person.name}</span>
                        {person.isMe && <span className="soft">you</span>}
                      </span>
                    </th>
                    <td className="end">
                      {person.wallet ? (
                        <>
                          <span className="mono soft">{short(person.wallet)}</span>
                          {person.hasKey && (
                            <span className="small soft block">
                              <KeyMark colour={person.colour} named /> Quantum-safe key
                            </span>
                          )}
                        </>
                      ) : (
                        <SeatAction
                          name={person.name}
                          keptFor={terms.signers[person.index]!.wallet}
                          wallet={wallet}
                          joined={mine !== null}
                          alone={ownerCode !== null && !creating}
                          busy={busy}
                          onJoin={(make) => join.mutate({ seat: person.index, make, quantumSafe })}
                        />
                      )}
                    </td>
                    {ownerCode && !vault && !creating && (
                      <td className="end">
                        {person.wallet && (
                          <FreeSeat
                            setup={id}
                            seat={person.index}
                            name={person.name}
                            code={ownerCode}
                          />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <Hint busy={busy}>{joinProblem}</Hint>
            {!vault && ownerCode && <Owner setup={setup} code={ownerCode} missing={missing} />}
            {!isJoining && (
              <>
                <h2>What everyone agrees to</h2>
                <TermsTable terms={terms} signers={false} />
              </>
            )}
            {!vault && !creating && (
              <p className="small soft">
                These terms can't be edited. If something is wrong, start again. An unfinished
                invite is deleted on {dateOf(setup.expiresAt)}.
              </p>
            )}
          </div>
          <div className="scene sticky">
            <Ring
              parts={vaultParts(vault ?? id, people, vault !== null)}
              count={people.length}
              seats={
                <Seats
                  people={people}
                  standing={({ wallet }) => (wallet ? "signed" : "absent")}
                  words={({ wallet }) => (wallet ? "Joined" : "Not here yet")}
                />
              }
            >
              <Needed needed={terms.needed} of={seats.length} />
            </Ring>
          </div>
        </section>
      </main>
    </>
  );
}

interface Joining {
  seat: number;
  /** Whether to make a test wallet for it. */
  make: boolean;
  /** Whether they answer with a quantum-safe key as well. */
  quantumSafe: boolean;
}

/** Asks a wallet to sign the terms, and takes the seat with that signature. */
function useJoin({ id, terms, seats }: SetupView) {
  const { signJoin, makeQuantumSafeKey } = useAccount();
  const showSetup = useShowSetup();
  const [busy, setBusy] = useState<string | null>(null);
  const join = useMutation({
    mutationFn: async ({ seat, make, quantumSafe }: Joining) => {
      const { name } = terms.signers[seat]!;
      if (make) setBusy(`Making a test wallet for ${name}.`);
      // Read here, because someone may have connected it a moment ago just for this.
      const joining = make ? await makeTestWallet(name) : current();
      if (!joining) throw new Error("Connect a wallet first.");
      const already = seats.find(({ wallet }) => wallet === joining.address);
      if (already) throw new Error(`This wallet has joined already, as ${already.name}.`);
      setBusy("Waiting for your wallet.");
      const key = quantumSafe ? await makeQuantumSafeKey() : null;
      const words = writeJoin(id, terms, seat, key && toHex(key.fingerprint));
      const signature = await signJoin(words, {
        advice:
          "Check the multisig's name and your own name. The codes stand for the terms on this page.",
      });
      setBusy("Taking the seat.");
      return api.join(id, {
        seat,
        wallet: joining.address,
        signature: toHex(signature),
        quantumSafe: key && {
          key: toHex(key.publicKey),
          signature: toHex(key.sign(words)),
        },
      });
    },
    onSuccess: showSetup,
    onSettled: () => setBusy(null),
  });
  return { join, busy, problem: join.error && reasonOf(join.error) };
}

function SeatAction(props: {
  name: string;
  /** Only this wallet can take the seat. */
  keptFor: string | null;
  wallet: Wallet | null;
  /** Whoever is looking has a seat already. */
  joined: boolean;
  /** They started this vault, so they may be trying it alone and want to play the others. */
  alone: boolean;
  busy: string | null;
  onJoin: (makeTestWallet: boolean) => void;
}) {
  const { name, keptFor, wallet, joined, alone, busy, onJoin } = props;
  const { connect } = useAccount();
  if (keptFor && wallet && keptFor !== wallet.address) {
    return (
      <span className="soft small">
        Only <span className="mono">{short(keptFor)}</span> can join
      </span>
    );
  }
  if (joined) {
    return alone && wallet?.kind === "test" && !keptFor ? (
      <Button className="link" waiting={busy !== null} onClick={() => onJoin(true)}>
        Sign as them too<span className="hidden">: {name}</span>
      </Button>
    ) : (
      <span className="soft">Not here yet</span>
    );
  }
  const join = () => onJoin(false);
  return (
    <Button
      className="btn slim"
      waiting={busy !== null}
      onClick={() => (wallet ? join() : connect({ name, then: join }))}
    >
      That's me<span className="hidden">: {name}</span>
    </Button>
  );
}

function Invite({ id }: { id: string }) {
  const link = `${location.origin}/join/${id}`;
  const onlyHere = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return (
    <div className="note invite">
      <QrCode text={link} label="The invite link as a code to scan" />
      <div>
        <span className="mono whole">{link}</span>
        <CopyButton text={link} className="btn slim">
          Copy the invite link
        </CopyButton>
        {onlyHere && (
          <span className="small soft">
            Lionmouth runs on this computer now, so this only opens here.
          </span>
        )}
      </div>
    </div>
  );
}

function FreeSeat(props: { setup: string; seat: number; name: string; code: string }) {
  const { setup, seat, name, code } = props;
  const showSetup = useShowSetup();
  const [asking, setAsking] = useState(false);
  const free = useMutation({
    mutationFn: () => api.freeSeat(setup, seat, code),
    onSuccess: (setup) => {
      showSetup(setup);
      setAsking(false);
    },
  });
  return (
    <>
      <button type="button" className="link small soft" onClick={() => setAsking(true)}>
        Remove<span className="hidden"> {name}</span>
      </button>
      {asking && (
        <Dialog title={`Remove ${name}?`} onClose={free.isPending ? null : () => setAsking(false)}>
          <p>
            Do this if the wrong person joined as {name}. Whoever opens the link next can join in
            their place, so ask {name} which wallet is theirs.
          </p>
          <div className="row">
            <Button className="btn" busy={free.isPending} onClick={() => free.mutate()}>
              Remove {name}
            </Button>
            {!free.isPending && (
              <button type="button" className="link" onClick={() => setAsking(false)}>
                Keep them
              </button>
            )}
          </div>
          <Hint>{free.error && reasonOf(free.error)}</Hint>
        </Dialog>
      )}
    </>
  );
}

/** What only the person who started the setup can do. */
function Owner(props: { setup: SetupView; code: string; missing: string | null }) {
  const { setup, code, missing } = props;
  const [, go] = useLocation();
  const showSetup = useShowSetup();
  const [cancelling, setCancelling] = useState(false);
  const create = useMutation({
    mutationFn: () => api.create(setup.id, code),
    onSuccess: showSetup,
  });
  const busy = create.isPending || setup.creating;
  const cancel = useMutation({
    mutationFn: () => api.cancel(setup.id, code),
    onSuccess: () => {
      setups.forget(setup.id);
      go("/vaults");
    },
  });
  return (
    <>
      <div className="row">
        <Button
          className="btn"
          disabled={missing !== null}
          busy={busy}
          onClick={() => create.mutate()}
        >
          {busy ? "Creating it on Stellar" : "Create the multisig"}
        </Button>
        {!busy && (
          <button type="button" className="link" onClick={() => setCancelling(true)}>
            Cancel the invite
          </button>
        )}
      </div>
      {create.error ? (
        <Hint>{reasonOf(create.error)}</Hint>
      ) : (
        <p className="small soft">
          {busy
            ? "This takes about 15 seconds."
            : (missing ?? "Check that you know every wallet above. Lionmouth pays the fee.")}
        </p>
      )}
      {cancelling && (
        <Dialog
          title="Cancel this invite?"
          onClose={cancel.isPending ? null : () => setCancelling(false)}
        >
          <p>The link stops working, and everyone who joined would have to join again.</p>
          <div className="row">
            <Button className="btn stop" busy={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel the invite
            </Button>
            {!cancel.isPending && (
              <button type="button" className="link" onClick={() => setCancelling(false)}>
                Keep it
              </button>
            )}
          </div>
          <Hint>{cancel.error && reasonOf(cancel.error)}</Hint>
        </Dialog>
      )}
    </>
  );
}

/** The vault exists. Before anyone uses it, their browser checks that it is what they signed. */
function Ready({ setup, vault }: { setup: SetupView; vault: string }) {
  const check = useNewVault(setup);
  if (check.data) {
    return (
      <p className="note bad" role="alert">
        <span>
          <b>Don't use this multisig.</b> It isn't what you all signed. {check.data}
        </span>
      </p>
    );
  }
  return (
    <>
      <p role="status">
        {check.data === null
          ? "Checked against the contract. It is exactly what everyone signed."
          : check.error
            ? "Couldn't reach Stellar to check it yet. Trying again."
            : "Checking it against the contract."}
      </p>
      {check.data === null && (
        <div className="row">
          <Link className="btn" href={`/v/${vault}`}>
            Open the multisig
          </Link>
          <Link className="link" href={`/v/${vault}/add-money`}>
            Add money
          </Link>
        </div>
      )}
    </>
  );
}
