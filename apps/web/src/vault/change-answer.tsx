/** The part of an answer that changes the vault itself: who it can pay, what it can call, who signs. */
import {
  accountKey,
  type Action,
  EXAMPLE_POOL,
  flawInAction,
  type Key,
  LIMITS,
  neededRange,
  readKey,
  type VaultView,
  viewAction,
  viewKey,
} from "@lionmouth/shared";
import { StrKey } from "@stellar/stellar-sdk";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useAccount } from "../account/account-context.tsx";
import { useWallet } from "../account/use-wallet.ts";
import { toHex } from "../data/hex.ts";
import { draft as drafts, standIns } from "../data/keep.ts";
import { lengthInWords } from "../data/time.ts";
import { count, reasonOf, short } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { CopyButton } from "../ui/copy.tsx";
import { Face } from "../ui/face.tsx";
import { Field, Pick } from "../ui/field.tsx";
import { Headline } from "../ui/money.tsx";
import { ContractCheck, PayeeCheck } from "../ui/place-check.tsx";
import { Slowly } from "../ui/slowly.tsx";
import {
  findTestWallet,
  makeSpareWallet,
  makeTestPayee,
  testWallets,
  type Wallet,
} from "../wallet/index.ts";
import { load } from "../wallet/load.ts";
import { headlineOf } from "./action.ts";
import { type Answering, type Flaw, isFlaw } from "./answering.ts";
import { type Kind, TITLES } from "./change-words.ts";
import { termsOf } from "./terms.ts";
import { useVaultHere } from "./vault-context.tsx";

export interface Changing {
  kind: Kind | "";
  /** The payee, contract or signer that leaves, or the signer who gets a key. */
  leaves: string;
  /** The name and the address of whoever or whatever joins. */
  name: string;
  address: string;
  /** What a signer's new quantum-safe key is known by. Null for someone who has none. */
  quantumSafe: string | null;
  /** How many must match with more or fewer signers. Null until someone picks a number. */
  needed: number | null;
}

export const BLANK: Changing = {
  kind: "",
  leaves: "",
  name: "",
  address: "",
  quantumSafe: null,
  needed: null,
};

const KIND = "change-kind";
const LEAVES = "change-leaves";
const NAME = "change-name";
const ADDRESS = "change-address";
const KEY = "change-key";

/** An address that nobody has, to find out whether anything but the address is wrong. */
const NOBODY = StrKey.encodeEd25519PublicKey(new Uint8Array(32));
const NOTHING = StrKey.encodeContract(new Uint8Array(32));

const joins = (kind: Kind) => kind.startsWith("add") || kind === "replace-signer";
/** Whether it is about someone or something that is on a list already. */
const picks = (kind: Kind) =>
  kind.startsWith("remove") || kind === "replace-signer" || kind === "new-key";
const isAboutSigners = (kind: Kind) => kind.endsWith("signer");

/** The changes that a vault can make as it is now. */
export function possible({ payees, contracts, signers }: VaultView): Kind[] {
  const can: Record<Kind, boolean> = {
    "add-payee": payees.length < LIMITS.listed,
    "remove-payee": payees.length > 0,
    "add-contract": contracts.length < LIMITS.listed,
    "remove-contract": contracts.length > 0,
    "add-signer": signers.length < LIMITS.signers.max,
    "replace-signer": true,
    "remove-signer": signers.length > LIMITS.signers.min,
    "new-key": signers.some(({ key }) => key.quantumSafe === null),
  };
  return (Object.keys(can) as Kind[]).filter((kind) => can[kind]);
}

/** How many signers there are after it. */
const signersAfter = (kind: Kind, { signers }: VaultView) =>
  signers.length + (kind === "add-signer" ? 1 : kind === "remove-signer" ? -1 : 0);

/** As close to what it is now as the vault allows, unless someone picked another number. */
function neededAfter(kind: Kind, vault: VaultView, picked: number | null): number {
  const { min, max } = neededRange(signersAfter(kind, vault));
  return Math.min(max, Math.max(min, picked ?? vault.needed));
}

export function useChangeAnswer(key: string) {
  const { vault } = useVaultHere();
  const [changing, setChanging] = useState<Changing>(() => ({
    ...BLANK,
    ...drafts.read<Partial<Changing>>(key, {}),
  }));
  useEffect(() => drafts.write(key, changing), [key, changing]);

  const read = () => readChange(vault, changing);
  const { kind } = changing;
  const answering: Answering = {
    draft: { text: kind ? JSON.stringify(changing) : "", complete: !isFlaw(read()) },
    read,
    note: `A change always waits ${lengthInWords(vault.wait)}, even if all of you agree.`,
    forget: () => drafts.write(key, null),
  };
  return { ...answering, changing, setChanging };
}

type ChangeAnswer = ReturnType<typeof useChangeAnswer>;

const tidy = (text: string) => text.trim().replace(/\s+/g, " ");

/** The whole change, or the first thing that is missing or that the vault wouldn't take. */
export function readChange(vault: VaultView, changing: Changing): Action | Flaw {
  const { kind, leaves } = changing;
  if (!kind) return { field: KIND, says: "Pick what should change first." };
  if (picks(kind) && !leaves) return { field: LEAVES, says: `Pick ${WHO[kind]} first.` };
  const name = tidy(changing.name);
  const address = changing.address.trim();
  if (joins(kind)) {
    if (!name) return { field: NAME, says: "Fill in the name first." };
    if (!address) return { field: ADDRESS, says: "Fill in the address first." };
    if (isAboutSigners(kind) && !StrKey.isValidEd25519PublicKey(address)) {
      return {
        field: ADDRESS,
        says: "That isn't the address of a wallet. It has 56 letters and digits, and starts with G.",
      };
    }
  }
  const quantumSafe = changing.quantumSafe?.trim().toLowerCase() ?? null;
  const takesKey = kind === "new-key" || (joins(kind) && isAboutSigners(kind));
  if (takesKey && (kind === "new-key" || quantumSafe !== null) && !isKey(quantumSafe ?? "")) {
    return {
      field: KEY,
      says: "That isn't a quantum-safe key. It has 64 digits and letters from a to f.",
    };
  }
  const build = (address: string): Action => {
    const needed = neededAfter(kind, vault, changing.needed);
    const signer = () => ({ name, wallet: address, key: keyOf(address, quantumSafe) });
    switch (kind) {
      case "add-payee":
        return {
          tag: "Change",
          values: [{ tag: "AddPayee", values: [{ name, wallet: address }] }],
        };
      case "add-contract":
        return { tag: "Change", values: [{ tag: "AddContract", values: [{ name, address }] }] };
      case "add-signer":
        return { tag: "Change", values: [{ tag: "AddSigner", values: [signer(), needed] }] };
      case "remove-payee":
        return { tag: "Change", values: [{ tag: "RemovePayee", values: [leaves] }] };
      case "remove-contract":
        return { tag: "Change", values: [{ tag: "RemoveContract", values: [leaves] }] };
      case "remove-signer":
        return { tag: "Change", values: [{ tag: "RemoveSigner", values: [leaves, needed] }] };
      case "replace-signer":
        return { tag: "Change", values: [{ tag: "ReplaceSigner", values: [leaves, signer()] }] };
      case "new-key": {
        // The same person with the same wallet takes their own place.
        const { wallet } = vault.signers.find(({ name }) => name === leaves)!;
        const same = { name: leaves, wallet, key: keyOf(wallet, quantumSafe) };
        return { tag: "Change", values: [{ tag: "ReplaceSigner", values: [leaves, same] }] };
      }
    }
  };
  const terms = termsOf(vault);
  const action = build(address);
  const says = flawInAction(terms, action);
  if (!says) return action;
  if (kind === "new-key") return { field: KEY, says };
  if (!joins(kind)) return { field: LEAVES, says };
  const isName = flawInAction(terms, build(kind === "add-contract" ? NOTHING : NOBODY)) !== null;
  return { field: isName ? NAME : ADDRESS, says };
}

/** Whom to pick, in the middle of a sentence. */
const WHO: Partial<Record<Kind, string>> = {
  "remove-payee": "who is removed",
  "remove-contract": "which contract is removed",
  "remove-signer": "who is removed",
  "replace-signer": "who gives up their place",
  "new-key": "whose key it is",
};

const isKey = (text: string) => /^[0-9a-f]{64}$/.test(text);

const keyOf = (wallet: string, quantumSafe: string | null): Key =>
  quantumSafe === null
    ? accountKey(wallet)
    : readKey({ ...viewKey(accountKey(wallet)), quantumSafe });

/** What the change comes down to, in the middle of the ring. */
export function ChangeMouth({ change: { read, changing } }: { change: ChangeAnswer }) {
  const { vault } = useVaultHere();
  const action = read();
  if (!isFlaw(action)) return <Headline of={headlineOf(viewAction(action), vault)} />;
  return (
    <span className="cap">{changing.kind ? TITLES[changing.kind] : "What should change?"}</span>
  );
}

interface ChangeProps {
  change: ChangeAnswer;
  /** What was wrong at the last try. */
  flaw: Flaw | null;
  onFlaw: (flaw: Flaw | null) => void;
  hint: string;
}

export function ChangeFields({ change, flaw, onFlaw, hint }: ChangeProps) {
  const { vault } = useVaultHere();
  const { changing, setChanging } = change;
  const { kind } = changing;
  const wrong = flaw?.field ?? null;
  const set = (part: Partial<Changing>) => {
    setChanging((now) => ({ ...now, ...part }));
    onFlaw(null);
  };
  return (
    <>
      <div className="field">
        <label htmlFor={KIND}>Which change?</label>
        <select
          id={KIND}
          className={wrong === KIND ? "box wrong" : "box"}
          aria-describedby={wrong === KIND ? hint : undefined}
          value={kind}
          onChange={(event) => set({ ...BLANK, kind: event.target.value as Kind | "" })}
        >
          <option value="">Pick one</option>
          {possible(vault).map((one) => (
            <option key={one} value={one}>
              {TITLES[one]}
            </option>
          ))}
        </select>
      </div>
      {kind && picks(kind) && (
        <Leaving kind={kind} changing={changing} set={set} wrong={wrong} hint={hint} />
      )}
      {kind && joins(kind) && (
        <Joining kind={kind} changing={changing} set={set} wrong={wrong} hint={hint} />
      )}
      {kind === "new-key" && (
        <NewKey changing={changing} set={set} wrong={wrong} hint={hint} who={changing.leaves} />
      )}
      {(kind === "add-signer" || kind === "remove-signer") && (
        <Needed kind={kind} changing={changing} set={set} />
      )}
    </>
  );
}

interface PartProps {
  kind: Kind;
  changing: Changing;
  set: (part: Partial<Changing>) => void;
}
interface FieldsProps extends PartProps {
  wrong: string | null;
  hint: string;
}

const ASKS: Partial<Record<Kind, string>> = {
  "remove-payee": "Who can't be paid any more?",
  "remove-contract": "Which contract can't be called any more?",
  "remove-signer": "Who doesn't sign any more?",
  "replace-signer": "Who gives up their place?",
  "new-key": "Whose key is it?",
};

/** Whoever or whatever leaves is on a list already, so nobody has to type a name. */
function Leaving({ kind, changing, set, wrong, hint }: FieldsProps) {
  const { vault } = useVaultHere();
  const from: { name: string; address: string; you?: boolean }[] =
    kind === "remove-contract"
      ? vault.contracts
      : (kind === "remove-payee"
          ? vault.payees
          : kind === "new-key"
            ? vault.signers.filter(({ key }) => key.quantumSafe === null)
            : vault.signers
        ).map(({ name, wallet }) => ({ name, address: wallet }));
  return (
    <fieldset aria-describedby={wrong === LEAVES ? hint : undefined}>
      <legend>{ASKS[kind]}</legend>
      {from.map(({ name, address }, index) => (
        <label className="pick" key={name}>
          <input
            id={index === 0 ? LEAVES : undefined}
            type="radio"
            name="leaves"
            checked={changing.leaves === name}
            // One signer's key is never another's.
            onChange={() => set({ leaves: name, quantumSafe: null })}
          />
          <b>{name}</b>
          <span className="mono soft key">
            <Face of={address} />
            {short(address)}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Joining({ kind, changing, set, wrong, hint }: FieldsProps) {
  const { vault } = useVaultHere();
  const { name, address, quantumSafe } = changing;
  const isContract = kind === "add-contract";
  const signs = isAboutSigners(kind);
  const called =
    tidy(name) || (isContract ? "the contract" : signs ? "the new signer" : "the payee");
  return (
    <div className="joining">
      <Field
        id={NAME}
        label={
          kind === "replace-signer"
            ? "Who takes it?"
            : isContract
              ? "What is it called?"
              : "What are they called?"
        }
        placeholder={isContract ? "Such as Pool" : signs ? "Such as Yaw" : "Such as Kwik Print"}
        value={name}
        onChange={(name) => set({ name })}
        wrong={wrong}
        hint={hint}
      />
      <p className="small soft">
        Everyone has to spell it the same way.
        {kind === "replace-signer" && " It can be the same person, if they only have a new wallet."}
        {!signs && " A name stands for one address for good, so a new address needs a new name."}
      </p>
      <Field
        address
        id={ADDRESS}
        label={signs ? `The address of ${called}'s wallet` : `Stellar address of ${called}`}
        placeholder={isContract ? "Starts with C" : signs ? "Starts with G" : "Starts with G or C"}
        value={address}
        onChange={(address) => set({ address })}
        wrong={wrong}
        hint={hint}
      />
      <p className="small soft">
        {isContract
          ? "Take it from where the contract's makers publish it."
          : "Ask them for it yourself, in person or on a number you know."}
      </p>
      {isContract ? (
        <ContractCheck address={address.trim()} />
      ) : (
        !signs && (
          <PayeeCheck address={address.trim()} assets={vault.assets.map(({ code }) => code)} />
        )
      )}
      {signs &&
        (quantumSafe === null ? (
          <button type="button" className="link small" onClick={() => set({ quantumSafe: "" })}>
            They have a quantum-safe key too
          </button>
        ) : (
          <>
            <KeyField
              label="Their quantum-safe key"
              changing={changing}
              set={set}
              wrong={wrong}
              hint={hint}
            />
            <button type="button" className="link small" onClick={() => set({ quantumSafe: null })}>
              They have no such key
            </button>
          </>
        ))}
      <StandIn kind={kind} set={set} />
    </div>
  );
}

function Needed({ kind, changing, set }: PartProps) {
  const { vault } = useVaultHere();
  const total = signersAfter(kind, vault);
  const { min, max } = neededRange(total);
  const now = neededAfter(kind, vault, changing.needed);
  return (
    <fieldset>
      <legend>How many answers have to match then?</legend>
      {Array.from({ length: max - min + 1 }, (_, index) => min + index).map((needed) => (
        <Pick
          key={needed}
          name="needed"
          checked={now === needed}
          onPick={() => set({ needed })}
          note={
            total - needed === 1
              ? "works with one signer away"
              : `works with ${count(total - needed).toLowerCase()} away`
          }
        >
          {needed} of {total}
        </Pick>
      ))}
    </fieldset>
  );
}

type KeyProps = Omit<FieldsProps, "kind">;

function KeyField({ label, changing, set, wrong, hint }: KeyProps & { label: string }) {
  return (
    <Field
      address
      id={KEY}
      label={label}
      placeholder="64 digits and letters"
      value={changing.quantumSafe ?? ""}
      onChange={(quantumSafe) => set({ quantumSafe })}
      wrong={wrong}
      hint={hint}
    />
  );
}

/** A quantum-safe key for someone who signs already, and keeps their name and their wallet. */
function NewKey({ who, ...props }: KeyProps & { who: string }) {
  const { me } = useVaultHere();
  if (me && who === me.name) return <OwnKey {...props} />;
  return (
    <div className="joining">
      <KeyField label={`The quantum-safe key of ${who || "this signer"}`} {...props} />
      <p className="small soft">
        Their wallet makes it, and Lionmouth shows it to them on the Signers screen. Ask them for it
        yourself, in person or on a number you know.
      </p>
      <TestKey who={who} set={props.set} />
    </div>
  );
}

/** Nobody has to tell a signer their own key, because their wallet makes it. */
function OwnKey(props: KeyProps) {
  const { quantumSafe } = props.changing;
  const { makeQuantumSafeKey } = useAccount();
  const make = useMutation({
    mutationFn: makeQuantumSafeKey,
    onSuccess: ({ fingerprint }) => props.set({ quantumSafe: toHex(fingerprint) }),
  });
  return (
    <div className="joining">
      <KeyField label="Your quantum-safe key" {...props} />
      {quantumSafe ? (
        <p className="small soft">
          The others need it from you. <CopyButton text={quantumSafe}>Copy it</CopyButton>
        </p>
      ) : (
        <p className="small soft">
          Your wallet makes it.{" "}
          <Button className="link" busy={make.isPending} onClick={() => make.mutate()}>
            {make.isPending ? "Asking your wallet" : "Fill it in"}
          </Button>
          {make.error && ` ${reasonOf(make.error)}`}
        </p>
      )}
    </div>
  );
}

/** Someone who plays this signer in the same browser has nobody to ask either. */
function TestKey({ who, set }: Pick<KeyProps, "set"> & { who: string }) {
  const { vault } = useVaultHere();
  const player = findTestWallet(vault.signers.find(({ name }) => name === who)?.wallet ?? "");
  const make = useMutation({
    mutationFn: async (player: Wallet) => {
      const { KEY_SENTENCE, quantumSafeKey } = await load(import("../wallet/library.ts"));
      return toHex(quantumSafeKey(await player.signMessage(KEY_SENTENCE)).fingerprint);
    },
    onSuccess: (quantumSafe) => set({ quantumSafe }),
  });
  if (!player) return null;
  return (
    <p className="small soft">
      Trying this alone?{" "}
      <Button className="link" busy={make.isPending} onClick={() => make.mutate(player)}>
        Fill in the key of {who}'s test wallet
      </Button>
      {make.error && ` ${reasonOf(make.error)}`}
    </p>
  );
}

/** What someone who only tries things out could call them. */
const NAMES = {
  payee: ["Kwik Print", "Osu Landlord", "Volta Power"],
  contract: ["Pool", "Test pool"],
  signer: ["Yaw", "Abena", "Kojo"],
};

/**
 * Someone trying Lionmouth alone has nobody to ask for an address. This fills one in, and the same one
 * for every signer they play, or their answers would never match.
 */
function StandIn({ kind, set }: Pick<PartProps, "kind" | "set">) {
  const { vault } = useVaultHere();
  const wallet = useWallet();
  const what = kind === "add-payee" ? "payee" : kind === "add-contract" ? "contract" : "signer";
  const used = new Set<string>([
    ...vault.signers.map(({ wallet }) => wallet),
    ...vault.payees.map(({ wallet }) => wallet),
    ...vault.contracts.map(({ address }) => address),
  ]);
  const taken = new Set(
    (what === "signer" ? vault.signers : [...vault.payees, ...vault.contracts]).map(({ name }) =>
      name.toLowerCase(),
    ),
  );
  const freeName = NAMES[what].find((name) => !taken.has(name.toLowerCase())) ?? "";
  const make = useMutation({
    mutationFn: async (): Promise<{ name: string; address: string }> => {
      if (what === "contract") return { name: freeName, address: EXAMPLE_POOL };
      if (what === "signer") {
        const spare = testWallets().find(({ address }) => !used.has(address));
        return spare ?? makeSpareWallet(freeName);
      }
      const kept = standIns.find(vault.id);
      if (kept && !used.has(kept.address)) return kept;
      const address = await makeTestPayee(vault.assets.map(({ code }) => code));
      const made = { name: freeName, address };
      standIns.keep(vault.id, made);
      return made;
    },
    onSuccess: ({ name, address }) => set({ name, address, quantumSafe: null }),
  });
  if (wallet?.kind !== "test" || (what === "contract" && used.has(EXAMPLE_POOL))) return null;
  return (
    <p className="small soft">
      Trying this alone?{" "}
      <Button className="link" busy={make.isPending} onClick={() => make.mutate()}>
        {make.isPending ? `Making a test ${what}` : `Use a test ${what}`}
      </Button>{" "}
      <span role="status">{make.isPending && <Slowly />}</span>
      {make.error && ` ${reasonOf(make.error)}`}
    </p>
  );
}
