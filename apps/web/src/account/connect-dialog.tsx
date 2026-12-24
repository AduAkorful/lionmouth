import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { reasonOf, short } from "../data/words.ts";
import { Logo } from "../ui/brand.tsx";
import { Button } from "../ui/button.tsx";
import { CopyButton } from "../ui/copy.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Face } from "../ui/face.tsx";
import { Hint, useHint } from "../ui/hint.tsx";
import { QrCode } from "../ui/qr.tsx";
import {
  backToPhone,
  canUsePhones,
  connect,
  connectPhone,
  listWallets,
  makeTestWallet,
  phoneWallets,
  testWallets,
  type WalletOption,
} from "../wallet/index.ts";
import type { Connecting } from "./account-context.tsx";
import { TestWallets } from "./test-wallets.tsx";

/**
 * A phone's browser has no extensions, so there is no use in offering one that isn't there. The wallets
 * on the phone itself can be opened with a link.
 */
const onPhone = () => matchMedia("(pointer: coarse)").matches;

/** The list of wallets, or what comes after picking one of them. */
type View =
  | { at: "list" }
  | { at: "test" }
  | { at: "extension"; option: WalletOption }
  /** Null for any wallet that has WalletConnect. */
  | { at: "phone"; option: WalletOption | null };

export function ConnectDialog({ why, onClose }: { why: Connecting; onClose: () => void }) {
  const [view, setView] = useState<View>({ at: "list" });
  /** Where a wallet was last asked for. Going back leaves that behind, with whatever comes of it. */
  const [askedIn, setAskedIn] = useState<View | null>(null);
  const [asking, setAsking] = useState(false);
  const [said, say] = useHint();
  const latest = useRef<object | null>(null);
  /** What a phone has to open, once it is known. */
  const [link, setLink] = useState<string | null>(null);
  const pairing = useRef<AbortController | null>(null);
  // Whoever closed the window meanwhile doesn't want to be asked for a signature any more.
  useEffect(
    () => () => {
      latest.current = null;
      pairing.current?.abort();
    },
    [],
  );

  const done = () => {
    onClose();
    why.then?.();
  };
  const attempt = async (from: View, action: () => Promise<unknown>) => {
    const mine = (latest.current = {});
    setView(from);
    setAskedIn(from);
    setAsking(true);
    say(null);
    let problem: string | null = null;
    try {
      await action();
    } catch (error) {
      problem = reasonOf(error);
    }
    if (latest.current !== mine) return;
    setAsking(false);
    if (problem) say(problem);
    else done();
  };
  const ask = (option: WalletOption, from: View = { at: "extension", option }) =>
    void attempt(from, () => connect(option.id));
  const askPhone = (option: WalletOption | null, from: View = { at: "phone", option }) => {
    pairing.current?.abort();
    const { signal } = (pairing.current = new AbortController());
    const here = onPhone();
    const app = option?.phoneApp ?? null;
    const show = (link: string) => {
      setLink(link);
      // A browser may refuse this by itself, and then there is a button for it.
      if (here && app) window.open(appLink(app, link), "_self", "noopener,noreferrer");
    };
    setLink(null);
    void attempt(from, () => connectPhone(show, { here, app, signal }));
  };

  const busy = asking && askedIn === view;
  const problem = askedIn === view ? said : null;
  const back = () => {
    pairing.current?.abort();
    setView({ at: "list" });
  };
  const frame = { onClose, onBack: back };

  if (view.at === "extension") {
    const { option } = view;
    return (
      <Popup
        {...frame}
        title={busy ? `Waiting for ${option.label}` : `Connect ${option.label}`}
        picture={<Waiting for={option} busy={busy} />}
      >
        {busy && <p className="soft">Allow the connection in its window.</p>}
        <Hint>{problem}</Hint>
        {/* An extension doesn't always tell when its window was closed, so this works meanwhile. */}
        <button
          type="button"
          className={busy ? "link" : "btn wide"}
          onClick={() => ask(option, view)}
        >
          {busy ? "No window? Ask again" : "Try again"}
        </button>
      </Popup>
    );
  }
  if (view.at === "phone") {
    return (
      <Popup
        {...frame}
        title={titleOf(view.option)}
        picture={onPhone() ? <Waiting for={view.option} busy={busy} /> : null}
      >
        {busy ? (
          <PhoneLink link={link} option={view.option} />
        ) : (
          <>
            <Hint>{problem}</Hint>
            <button type="button" className="btn wide" onClick={() => askPhone(view.option, view)}>
              Try again
            </button>
          </>
        )}
      </Popup>
    );
  }
  if (view.at === "test") {
    return (
      <Popup {...frame} title="Use a test wallet">
        <p className="soft">It lives in this browser and holds test money only.</p>
        <MakeTestWallet
          name={why.name ?? ""}
          busy={busy}
          onMake={(name, quantumSafe) =>
            void attempt(view, () => makeTestWallet(name, quantumSafe))
          }
        />
        <Hint busy={busy ? "Making it and asking for test money." : null}>{problem}</Hint>
        <TestWallets title="Made before" onSwitch={done} />
      </Popup>
    );
  }
  return (
    <Popup onClose={onClose} title="Connect a wallet">
      <p className="soft">It signs for you, and Lionmouth never sees your key.</p>
      <Choices
        onPick={(option) => ask(option)}
        onPhone={(option) => askPhone(option)}
        onBackTo={(address) => {
          backToPhone(address);
          done();
        }}
        testWallet={
          <button
            type="button"
            className="choice"
            key="test"
            onClick={() => setView({ at: "test" })}
          >
            <Face of="test wallet" colour="var(--me)" />
            <b>Test wallet</b>
            <span className="soft small">
              {testWallets().length > 0 ? `${testWallets().length} made` : "No install"}
            </span>
          </button>
        }
      />
    </Popup>
  );
}

const appLink = (app: string, link: string) => `${app}wc?uri=${encodeURIComponent(link)}`;

const titleOf = (option: WalletOption | null) =>
  !onPhone() ? "Scan with your phone" : option ? `Connect ${option.label}` : "Connect your wallet";

/** How to get the link to the wallet: a code for another device, or a button on the phone itself. */
function PhoneLink({ link, option }: { link: string | null; option: WalletOption | null }) {
  // Its place is there before the link is, so the window doesn't grow.
  const copy = (
    <CopyButton text={link ?? ""} className={link ? "link" : "link not-yet"}>
      Copy the link instead
    </CopyButton>
  );
  if (!onPhone()) {
    return (
      <>
        <p className="soft">Use Varial, or any wallet with WalletConnect, on the test network.</p>
        <div className="scan">
          {link && <QrCode text={link} label="A code to scan with your wallet" />}
        </div>
        {copy}
      </>
    );
  }
  const label = option?.label ?? "a wallet";
  const href = link && (option?.phoneApp ? appLink(option.phoneApp, link) : link);
  return (
    <>
      <p className="soft">Set it to the test network first, then allow the connection.</p>
      {href ? (
        <a className="btn wide" href={href}>
          Open {label}
        </a>
      ) : (
        <span className="btn wide" aria-disabled="true">
          Open {label}
        </span>
      )}
      {option ? (
        <a className="link" href={option.installUrl!} target="_blank" rel="noreferrer">
          Get {option.label}
        </a>
      ) : (
        copy
      )}
    </>
  );
}

interface PopupProps {
  title: string;
  /** In place of the logo. */
  picture?: ReactNode;
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
}

/** A small window with a picture on top, and everything in the middle. */
function Popup({ title, picture = <Logo />, onBack, onClose, children }: PopupProps) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      className="popup"
      above={
        <>
          <div className="popup-bar">
            {onBack && <BarButton name="Back" path="M12.5 4.5 7 10l5.5 5.5" onClick={onBack} />}
            <BarButton name="Close" path="m5 5 10 10M15 5 5 15" onClick={onClose} />
          </div>
          {picture}
        </>
      }
    >
      {children}
    </Dialog>
  );
}

function BarButton({ name, path, onClick }: { name: string; path: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={name} onClick={onClick}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  );
}

/** Its logo, or its first letter if that can't be loaded. */
function WalletIcon({ of: { icon, label } }: { of: WalletOption }) {
  const [missing, setMissing] = useState(false);
  return icon && !missing ? (
    <img src={icon} alt="" width="28" height="28" onError={() => setMissing(true)} />
  ) : (
    <span className="initial" aria-hidden="true">
      {label[0]}
    </span>
  );
}

/** A phone, for any wallet that lives on one. */
const PhoneIcon = () => (
  <svg className="phone" viewBox="0 0 28 28" aria-hidden="true">
    <rect x="7.5" y="3.5" width="13" height="21" rx="3.5" />
    <path d="M12.5 21h3" />
  </svg>
);

/** The wallet that was asked, with a light going round it until it answers. */
const Waiting = ({ for: option, busy }: { for: WalletOption | null; busy: boolean }) => (
  <span className={busy ? "waiting busy" : "waiting"}>
    {option ? <WalletIcon of={option} /> : <PhoneIcon />}
  </span>
);

interface ChoicesProps {
  testWallet: ReactNode;
  onPick: (option: WalletOption) => void;
  /** Null for any wallet that has WalletConnect. */
  onPhone: (option: WalletOption | null) => void;
  onBackTo: (address: string) => void;
}

/** How many milliseconds the list waits for wallets to say that they are here. */
const QUICK = 250;

/** One row for each wallet. Those that work in this browser right now come first. */
function Choices({ testWallet, onPick, onPhone: onPickPhone, onBackTo }: ChoicesProps) {
  // An extension that is there says so at once. Whoever is slow about it still gets its turn.
  const quick = useQuery({
    queryKey: ["wallets", QUICK],
    queryFn: () => listWallets(QUICK),
    staleTime: 0,
  });
  const all = useQuery({ queryKey: ["wallets"], queryFn: () => listWallets(), staleTime: 0 });
  const wallets = all.data ? all : quick;
  const phones = useQuery({ queryKey: ["phones"], queryFn: canUsePhones, staleTime: 0 });
  const phone = onPhone();
  if (wallets.isPending || phones.isPending) {
    // Empty rows keep the place, so nothing moves under the pointer.
    return (
      <div className="choices">
        <p className="hidden">Looking for your wallets.</p>
        {(phone ? [0, 1, 2] : [0, 1, 2, 3, 4, 5]).map((i) => (
          <span className="choice" key={i} />
        ))}
      </div>
    );
  }
  const installed = wallets.data?.filter((option) => option.installed && !option.lacks) ?? [];
  const useless = wallets.data?.filter((option) => option.lacks) ?? [];
  const apps = wallets.data?.filter((option) => option.phoneApp && !option.installed) ?? [];
  const others = phone ? [] : (wallets.data?.filter((option) => !option.installed) ?? []);
  return (
    <div className="choices">
      {installed.map((option) => (
        <button type="button" className="choice" key={option.id} onClick={() => onPick(option)}>
          <WalletIcon of={option} />
          <b>{option.label}</b>
          <span className="soft small">Installed</span>
        </button>
      ))}
      {phoneWallets().map(({ address, label }) => (
        <button type="button" className="choice" key={address} onClick={() => onBackTo(address)}>
          <PhoneIcon />
          <b>{label}</b>
          <span className="soft small">{short(address)}</span>
        </button>
      ))}
      {phones.data && phone && (
        <>
          {apps.map((option) => (
            <button
              type="button"
              className="choice"
              key={option.id}
              onClick={() => onPickPhone(option)}
            >
              <WalletIcon of={option} />
              <b>{option.label}</b>
              <span className="soft small">Open the app</span>
            </button>
          ))}
          <button type="button" className="choice" onClick={() => onPickPhone(null)}>
            <PhoneIcon />
            <b>Another wallet</b>
          </button>
        </>
      )}
      {testWallet}
      {phones.data && !phone && (
        <button type="button" className="choice" onClick={() => onPickPhone(null)}>
          <PhoneIcon />
          <b>Phone wallet</b>
          <span className="soft small">Scan a code</span>
        </button>
      )}
      {others.map((option) => (
        <a
          className="choice"
          key={option.id}
          href={option.installUrl!}
          target="_blank"
          rel="noreferrer"
        >
          <WalletIcon of={option} />
          <b>{option.label}</b>
          <span className="soft small">Get it</span>
        </a>
      ))}
      {/* Someone who has it would wonder where it is. */}
      {useless.map((option) => (
        <span className="choice" key={option.id} aria-disabled="true">
          <WalletIcon of={option} />
          <b>{option.label}</b>
          <span className="soft small">{option.lacks}</span>
        </span>
      ))}
      {wallets.error && <Hint>{reasonOf(wallets.error)}</Hint>}
      {phone && !phones.data && installed.length === 0 && (
        <p className="soft small">Other wallets are browser extensions, so they need a computer.</p>
      )}
    </div>
  );
}

interface MakeTestWalletProps {
  /** What it could be called. */
  name: string;
  busy: boolean;
  onMake: (name: string, quantumSafe: boolean) => void;
}

function MakeTestWallet({ name: suggested, busy, onMake }: MakeTestWalletProps) {
  const [name, setName] = useState(suggested);
  const [quantumSafe, setQuantumSafe] = useState(true);
  const make = (event: FormEvent) => {
    event.preventDefault();
    onMake(name.trim() || `Test wallet ${testWallets().length + 1}`, quantumSafe);
  };
  return (
    <form onSubmit={make}>
      <div className="field">
        <label htmlFor="test-name">Give it a name</label>
        <input
          id="test-name"
          className="box"
          placeholder="Like Ama"
          maxLength={32}
          autoComplete="off"
          // On a phone this would cover half of the window with a keyboard.
          autoFocus={!onPhone()}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <fieldset>
        <legend>What should it sign with?</legend>
        <label className="pick plain">
          <input
            type="radio"
            name="test-key"
            checked={quantumSafe}
            onChange={() => setQuantumSafe(true)}
          />
          <span>
            <b>A quantum-safe key</b>
            <span className="soft small">ML-DSA-65</span>
          </span>
        </label>
        <label className="pick plain">
          <input
            type="radio"
            name="test-key"
            checked={!quantumSafe}
            onChange={() => setQuantumSafe(false)}
          />
          <span>
            <b>An ordinary key</b>
            <span className="soft small">Ed25519</span>
          </span>
        </label>
      </fieldset>
      <Button type="submit" className="btn wide" busy={busy}>
        Make it
      </Button>
    </form>
  );
}
