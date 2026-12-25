import { Address } from "@stellar/stellar-sdk";

/**
 * What a signer's sentences are checked with. It is given separately from their wallet, because an
 * account's own key can be switched off, so it can't be assumed from the address.
 */
export type Key =
  /**
   * The kind of key Stellar's accounts have.
   */
  | { tag: "Ed25519"; values: readonly [Uint8Array] }
  /**
   * The same, and a quantum-safe key, which is ML-DSA-65. Both have to sign, so an answer stays
   * safe if either kind is ever broken. The second is long, so the vault keeps its SHA-256, and
   * the signer shows the key itself each time they sign.
   */
  | { tag: "Hybrid"; values: readonly [Uint8Array, Uint8Array] };

/**
 * A call to a contract on the vault's list.
 */
export interface Call {
  /**
   * The list of arguments in Stellar's own format, so what is signed is exactly what is sent.
   */
  args: Uint8Array;
  /**
   * The contract's name in the vault's list.
   */
  contract: string;
  function: string;
  /**
   * The only money that may leave the vault during the call. Each goes to a contract on the list
   * or to a payee in the book.
   */
  money: Array<Payment>;
  /**
   * What the contract calls its arguments, for the sentence. The vault can't check them.
   */
  names: Array<string>;
}

/**
 * A signer's answer before it is opened.
 */
export interface Seal {
  /**
   * SHA-256 of the sentence the signer signed, prefixed as SEP-53 requires.
   */
  hash: Uint8Array;
  /**
   * The answer, encrypted until the question opens. The vault stores it and never reads it.
   */
  locked: Uint8Array;
}

/**
 * Struct: Asset
 */
export interface Asset {
  code: string;
  /**
   * Read from the token itself, never typed in.
   */
  decimals: number;
  token: string;
}

/**
 * Someone the vault can pay.
 */
export interface Payee {
  name: string;
  wallet: string;
}

/**
 * Struct: Rules
 */
export interface Rules {
  /**
   * How many answers must match before the vault does anything.
   */
  needed: number;
  /**
   * How long, in seconds, a decision waits when something about it is unusual. A change to the
   * vault itself always waits.
   */
  wait: bigint;
}

/**
 * What a signer wants the vault to do.
 */
export type Action =
  | { tag: "Pay"; values: readonly [Payment] }
  | { tag: "Call"; values: readonly [Call] }
  | { tag: "Change"; values: readonly [Change] };

/**
 * A signer's answer once it is opened.
 */
export interface Answer {
  action: Action;
  /**
   * Random, so nobody can work out a sealed answer by guessing.
   */
  secret: Uint8Array;
  signer: string;
}

/**
 * A change to the vault itself. The name of a payee, a contract or a signer is as the vault has it.
 */
export type Change =
  | { tag: "AddPayee"; values: readonly [Payee] }
  | { tag: "RemovePayee"; values: readonly [string] }
  | { tag: "AddContract"; values: readonly [Contract2] }
  | { tag: "RemoveContract"; values: readonly [string] }
  /**
   * Someone new, and how many answers must match from then on.
   */
  | { tag: "AddSigner"; values: readonly [Signer, number] }
  /**
   * The signer who leaves, and how many answers must match from then on.
   */
  | { tag: "RemoveSigner"; values: readonly [string, number] }
  /**
   * Puts someone else, or the same person with another wallet or key, in this signer's place.
   */
  | { tag: "ReplaceSigner"; values: readonly [string, Signer] };

/**
 * One of the people who control the vault.
 */
export interface Signer {
  key: Key;
  name: string;
  /**
   * Asks questions and stops decisions with this wallet's authorisation.
   */
  wallet: string;
}

/**
 * Union: Status
 */
export type Status =
  /**
   * Taking answers, or waiting for them to be opened.
   */
  | { tag: "Asked"; values: void }
  /**
   * Enough answers matched, but something was unusual. Holds the time the wait ends. From then
   * on anyone can run it, and until someone does, any signer can still stop it.
   */
  | { tag: "Waiting"; values: readonly [Action, bigint] }
  /**
   * It was paid, or the call or the change was made.
   */
  | { tag: "Done"; values: readonly [Action] }
  /**
   * Too few answers matched. Nothing moved.
   */
  | { tag: "NoMatch"; values: void }
  /**
   * A signer stopped it while it waited. Holds what was stopped, and who did. Nothing moved.
   */
  | { tag: "Stopped"; values: readonly [Action, string] }
  /**
   * A signer gave up on it before anything was decided. Holds who did. Nothing moved.
   */
  | { tag: "Abandoned"; values: readonly [string] }
  /**
   * The signers changed before it was settled, so it is over. Nothing moved.
   */
  | { tag: "CalledOff"; values: void };

/**
 * Struct: Payment
 */
export interface Payment {
  /**
   * In the token's smallest unit.
   */
  amount: bigint;
  asset: string;
  payee: string;
}

/**
 * A contract the vault can call.
 */
export interface Contract2 {
  address: string;
  name: string;
}

/**
 * An asset as it is given when the vault is created.
 */
export interface NewAsset {
  code: string;
  token: string;
}

/**
 * Struct: Question
 */
export interface Question {
  /**
   * The answers opened so far, kept as the record of who said what.
   */
  answers: Array<Answer>;
  asked_by: string;
  id: number;
  /**
   * What the question is about, such as "Invoice 1042". Never a payee or an amount.
   */
  label: string;
  /**
   * When the answers open, in seconds since 1970.
   */
  opens_at: bigint;
  status: Status;
}

/**
 * Struct: Settings
 */
export interface Settings {
  assets: Array<Asset>;
  /**
   * The only contracts the vault can call.
   */
  contracts: Array<Contract2>;
  /**
   * What the signers call this vault, such as "Studio money".
   */
  name: string;
  rules: Rules;
  signers: Array<Signer>;
}

/**
 * A signature of the same kind as the signer's key.
 */
export type Signature =
  | { tag: "Ed25519"; values: readonly [Uint8Array] }
  /**
   * The ordinary signature, the quantum-safe key itself, and its signature.
   */
  | { tag: "Hybrid"; values: readonly [Uint8Array, Uint8Array, Uint8Array] };

/**
 * Every way the vault can refuse a call.
 */
export const Error = {
  /**
   * A vault needs between 3 and 15 signers.
   */
  1: { message: "WrongNumberOfSigners" },
  /**
   * The number needed must be at least two, over half of the signers, and fewer than all of them.
   */
  2: { message: "WrongNumberNeeded" },
  /**
   * The wait must be between one minute and 14 days.
   */
  3: { message: "WrongWait" },
  /**
   * Names, labels and codes may only use plain characters, so a signed sentence has one meaning.
   */
  4: { message: "TextNotAllowed" },
  /**
   * A name, a signer's wallet or key, or the address of an asset or a contract is there twice.
   */
  5: { message: "Duplicate" },
  /**
   * A vault needs at least one asset, and each may have at most 18 decimals.
   */
  6: { message: "AssetNotSupported" },
  /**
   * A vault can't be its own payee.
   */
  7: { message: "PayeeNotAllowed" },
  /**
   * A new vault needs at least one payee or contract. A change has to change something.
   */
  8: { message: "NothingToDo" },
  /**
   * A contract on the list doesn't exist, or is the vault itself.
   */
  9: { message: "ContractNotAllowed" },
  /**
   * This name stood for another address before. A new address needs a new name, so nobody can mix
   * them up.
   */
  10: { message: "NameTaken" },
  /**
   * A vault can have at most 50 payees and 50 contracts.
   */
  11: { message: "ListFull" },
  /**
   * Only a signer of this vault can do this.
   */
  20: { message: "NotASigner" },
  /**
   * A question must open between one minute and 14 days from now.
   */
  21: { message: "WrongOpeningTime" },
  /**
   * There is no question with this number.
   */
  22: { message: "NoSuchQuestion" },
  /**
   * Answers close 30 seconds before they open, or when the signers change.
   */
  23: { message: "SealingClosed" },
  /**
   * This signer has already answered. An answer can't be changed.
   */
  24: { message: "AlreadySealed" },
  /**
   * The locked copy of an answer is empty or too long.
   */
  25: { message: "WrongLockedSize" },
  /**
   * The signature was made with another key than the one this signer has in the vault.
   */
  26: { message: "WrongKey" },
  /**
   * It isn't time to open the answers yet, or to give up on them.
   */
  40: { message: "TooEarly" },
  /**
   * This question has already been decided, or it was called off.
   */
  41: { message: "AlreadyDecided" },
  /**
   * The same signer's answer was passed twice.
   */
  42: { message: "AnswerRepeated" },
  /**
   * This signer didn't seal an answer to this question.
   */
  43: { message: "NothingSealed" },
  /**
   * The answer isn't the one this signer sealed.
   */
  44: { message: "NotWhatWasSealed" },
  /**
   * The payee isn't in the vault's book.
   */
  45: { message: "UnknownPayee" },
  /**
   * The vault doesn't hold this asset.
   */
  46: { message: "UnknownAsset" },
  /**
   * An amount must be more than zero.
   */
  47: { message: "WrongAmount" },
  /**
   * Some answers haven't been opened yet. For the first ten minutes all of them are needed, and
   * after that only those that could still change the result.
   */
  48: { message: "AnswersMissing" },
  /**
   * Nobody opened this question in time. Nothing moved, and it has to be asked again.
   */
  49: { message: "TooLate" },
  /**
   * The token refused the payment. The vault may not hold enough, or the payee may not be able to
   * receive this asset yet. Nothing was recorded, so it can be tried again.
   */
  50: { message: "PaymentFailed" },
  /**
   * The contract isn't on the vault's list.
   */
  51: { message: "UnknownContract" },
  /**
   * This call can't be put into words in full, so nobody could know what they signed.
   */
  52: { message: "CantBeSaid" },
  /**
   * This would spend one of the vault's assets by calling its token. A payment does that, to a
   * payee.
   */
  53: { message: "UsePayment" },
  /**
   * The contract refused the call, or it tried to take money the call doesn't name. Nothing was
   * recorded, so it can be tried again.
   */
  54: { message: "CallFailed" },
  /**
   * There is nothing here to run or stop.
   */
  60: { message: "NotWaiting" },
  /**
   * The wait isn't over yet, so any signer can still stop this.
   */
  61: { message: "StillWaiting" },
  /**
   * This signer has already stopped a change that takes away a signer's place. The others have
   * asked again since, so now it is for someone else to stop.
   */
  62: { message: "CantStopAgain" },
};

/**
 * Event: Paid
 */
export interface PaidEvent {
  name: "Paid";
  data: {
    question: number;
    payee?: string;
    asset?: string;
    amount?: bigint;
  };
}

/**
 * Event: Asked
 */
export interface AskedEvent {
  name: "Asked";
  data: {
    question: number;
    signer?: string;
    label?: string;
    opens_at?: bigint;
  };
}

/**
 * Event: Called
 */
export interface CalledEvent {
  name: "Called";
  data: {
    question: number;
    contract?: string;
    function?: string;
  };
}

/**
 * Event: Sealed
 */
export interface SealedEvent {
  name: "Sealed";
  data: {
    question: number;
    signer: string;
    hash?: Uint8Array;
  };
}

/**
 * The vault's payees, contracts or signers are different from now on.
 */
export interface ChangedEvent {
  name: "Changed";
  data: {
    question: number;
    change?: Change;
  };
}

/**
 * Event: NoMatch
 */
export interface NoMatchEvent {
  name: "NoMatch";
  data: {
    question: number;
  };
}

/**
 * Event: Stopped
 */
export interface StoppedEvent {
  name: "Stopped";
  data: {
    question: number;
    signer: string;
  };
}

/**
 * Event: Waiting
 */
export interface WaitingEvent {
  name: "Waiting";
  data: {
    question: number;
    until?: bigint;
  };
}
export type ContractEvent =
  | PaidEvent
  | AskedEvent
  | CalledEvent
  | SealedEvent
  | ChangedEvent
  | NoMatchEvent
  | StoppedEvent
  | WaitingEvent;
