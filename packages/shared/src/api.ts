/**
 * What the backend and the app say to each other. Amounts are in the token's smallest unit and
 * written as text, because JSON can't hold large numbers exactly. Times are in seconds since 1970.
 */

/**
 * "expired" means nobody opened the question, or ran what it decided, in time. "called-off" means that
 * the signers changed before it was settled. Either way, nothing happened.
 */
export type QuestionStatus =
  "asked" | "waiting" | "done" | "stopped" | "no-match" | "expired" | "called-off";
export type ChangeKind =
  "asked" | "sealed" | "waiting" | "paid" | "called" | "changed" | "stopped" | "no-match";

export interface PaymentView {
  payee: string;
  asset: string;
  amount: string;
}

/** A call to a contract on the vault's list. */
export interface CallView {
  /** The contract's name in the list. */
  contract: string;
  function: string;
  /** What the contract calls its arguments. */
  names: string[];
  /** The arguments in Stellar's own format, in base64. `sayArguments` puts them into words. */
  args: string;
  /** The only money that may leave the vault during the call, and which contract or payee gets it. */
  money: PaymentView[];
}

/** A change to the vault itself. */
export type VaultChangeView =
  | { change: "add-payee" | "add-contract"; name: string; address: string }
  | { change: "remove-payee" | "remove-contract"; name: string }
  /** `needed` is how many answers must match from then on. */
  | { change: "add-signer"; signer: SignerView; needed: number }
  | { change: "remove-signer"; name: string; needed: number }
  /** `name` is the signer who gives up their place. */
  | { change: "replace-signer"; name: string; signer: SignerView };

export type ActionView =
  | ({ kind: "pay" } & PaymentView)
  | ({ kind: "call" } & CallView)
  | ({ kind: "change" } & VaultChangeView);

/** Something that happened to a question, and the transaction that proves it. */
export interface ChangeView {
  kind: ChangeKind;
  /** Who asked, whose answer was sealed, or who stopped it. */
  signer: string | null;
  transaction: string;
  at: number;
}

export interface QuestionView {
  id: number;
  label: string;
  askedBy: string;
  opensAt: number;
  expiresAt: number;
  status: QuestionStatus;
  /** The wallets of everyone who has sealed an answer. */
  sealedBy: string[];
  /** Those of them who signed it with a quantum-safe key too. Whoever we aren't sure about is left out. */
  signedWithBoth: string[];
  /** Empty until the question is opened. */
  answers: { signer: string; action: ActionView }[];
  /** What was done, is waiting to be, or was stopped. */
  action: ActionView | null;
  waitsUntil: number | null;
  /** The signer who stopped it. */
  stoppedBy: string | null;
  /** Why the question hasn't been opened, or what it decided isn't done, if something is in the way. */
  problem: string | null;
  /** How much more the vault needs before it can be done, if that is what is in the way. */
  short: { asset: string; amount: string } | null;
  /** Oldest first. Stellar keeps a week of these, so older ones can be missing. */
  history: ChangeView[];
  /** Who could answer it, and how many had to match, if the signers have changed since. */
  former: Pick<VaultView, "needed" | "signers"> | null;
}

/** What a signer's answers are checked with. All of it is in hex. */
export interface KeyView {
  ordinary: string;
  /** The SHA-256 of their quantum-safe key, or null if they have none. */
  quantumSafe: string | null;
}

export interface SignerView {
  name: string;
  wallet: string;
  key: KeyView;
}

export interface VaultView {
  id: string;
  name: string;
  signers: SignerView[];
  /** How many answers must match. */
  needed: number;
  /** How long an unusual decision waits, in seconds. */
  wait: number;
  /** A balance is null if the token didn't answer. */
  assets: { code: string; token: string; decimals: number; balance: string | null }[];
  payees: { name: string; wallet: string }[];
  /** The only contracts the vault can call. */
  contracts: { name: string; address: string }[];
  /** The newest 50, and any older one that can still change. Newest first. */
  questions: QuestionView[];
}

/**
 * A call that a wallet has already signed: asking, answering or stopping, or a transfer of one of the
 * vault's assets into the vault.
 */
export interface CallRequest {
  /** As XDR, in base64. */
  transaction: string;
}

export interface CallReply {
  /** The transaction's hash, or null if the same answer was already sealed. */
  transaction: string | null;
  vault: VaultView;
}

/** One line in someone's list of vaults. */
export interface VaultSummary {
  id: string;
  name: string;
  needed: number;
  signers: { name: string; wallet: string }[];
  assets: VaultView["assets"];
  /** Questions that still take answers and don't have this wallet's. */
  toSign: number;
  /** Decisions that are waiting, and that this wallet could stop. */
  waiting: number;
}

export interface WalletView {
  /** The vaults this wallet is a signer of, newest first. */
  vaults: VaultSummary[];
}

/** What a new vault will be. Nobody can change it once it is proposed: they would start again. */
export interface SetupTerms {
  name: string;
  /** In the order they will have in the vault. With a wallet, only that wallet can take the seat. */
  signers: { name: string; wallet: string | null }[];
  needed: number;
  /** In seconds. */
  wait: number;
  /** Codes from `ASSETS`. */
  assets: string[];
  payees: { name: string; wallet: string }[];
  /** The only contracts the vault will be able to call. */
  contracts: { name: string; address: string }[];
}

/** A signer's place in a vault that is being set up. */
export interface SeatView {
  name: string;
  /** Who took it, or null while it is free. */
  wallet: string | null;
  /** Hex. That wallet's signature of the join sentence, so any browser can check it. */
  signature: string | null;
  /** Hex. The SHA-256 of their quantum-safe key, if they have one. The join sentence names it. */
  quantumSafe: string | null;
}

/** A vault that is waiting for its signers. Whoever has the link can see it and take a seat. */
export interface SetupView {
  id: string;
  terms: SetupTerms;
  /** In the same order as `terms.signers`. */
  seats: SeatView[];
  /** The vault is being created right now, so nothing about its signers can change any more. */
  creating: boolean;
  /** The vault's address once it exists. */
  vault: string | null;
  createdAt: number;
  expiresAt: number;
}

export interface SetupReply {
  setup: SetupView;
  /**
   * Lets its holder free a seat, cancel the setup and create the vault. Shown once, and kept by the
   * browser that started the setup. It gives no rights over the vault itself.
   */
  ownerCode: string;
}

export interface JoinRequest {
  /** Which seat, counted from 0. */
  seat: number;
  wallet: string;
  /** Hex. */
  signature: string;
  /**
   * For a signer who will answer with a quantum-safe key as well: it, and its signature of the same
   * sentence, both in hex.
   */
  quantumSafe: { key: string; signature: string } | null;
}

/** What someone can try in the thief demo. */
export type AttackRequest =
  /** Sending a false bill to some signers, by their places in the vault's list. */
  | { kind: "bill"; to: number[] }
  /** Asking for the money, and answering, with the key of one signer. */
  | { kind: "key" }
  /** Telling every signer that a call takes less than it does. */
  | { kind: "zero" };

export interface AttackView {
  kind: AttackRequest["kind"];
  /** The wallets of the signers whose answer is the one the thief wants. */
  fooled: string[];
  /** The number of the request it is about, once that has been asked. */
  question: number | null;
  /** What Stellar said when the thief tried to answer for somebody else. */
  refused: string | null;
  /** Nothing the thief wants can come of it any more, or it has worked. */
  over: boolean;
  /** Why it never got to the vault, if it didn't. */
  failed: string | null;
}

/** How the app reaches wallets on a phone, through WalletConnect. */
export interface PhoneLinkView {
  /** Says whose app is asking. It isn't a secret: every visitor's browser sends it. */
  projectId: string;
  /** The server that passes the sealed messages on. */
  relay: string;
}

/** What the app has to know about the server it came from. */
export interface SettingsView {
  /** Null if this server has no project ID, and then the app offers no phone wallets. */
  phones: PhoneLinkView | null;
  /** In base64url. A browser takes reminders only from the server with this key. */
  reminderKey: string;
}

/** Where a browser can be reached, and the two keys that only it can open messages with. */
export interface DeviceView {
  /** An address at the notification service of the browser's maker. Whoever has it can send there. */
  endpoint: string;
  /** Both in base64url. */
  p256dh: string;
  auth: string;
}

/** Turns the reminders for one wallet on or off on one device. */
export interface RemindersRequest {
  wallet: string;
  device: DeviceView;
  on: boolean;
}

/**
 * What a reminder is about: something was asked, the answers open soon and theirs is missing, or
 * something waits and can still be stopped.
 */
export type Moment = "asked" | "soon" | "waiting";

/** What a device gets. It says nothing about payments, or about anyone's answer. */
export interface ReminderView {
  moment: Moment;
  vault: string;
  /** The vault's name. */
  name: string;
  question: number;
  label: string;
  /** When it is too late to answer, or to stop it. For "soon", when the answers open. */
  at: number;
}

/** One visitor's go at robbing a vault. Whoever knows its `id` can play it. */
export interface GameView {
  id: string;
  /** How many of the `THEFT.steps` it takes to make a vault are done. */
  step: number;
  /** The vault's address, once it is ready. */
  vault: string | null;
  /** The thief's own wallet. The money has to end up here. */
  thief: string | null;
  /** Oldest first. */
  attacks: AttackView[];
  /** Why there can't be another attack on this vault, or null if there can. */
  ended: "won" | "worn-out" | null;
}

export interface ErrorReply {
  error: {
    /** One of the vault's own refusals, such as "SealingClosed", or one of the backend's. */
    code: string;
    message: string;
  };
}
