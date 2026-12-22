import {Address} from '@stellar/stellar-sdk';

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
   * How many answers must match before money moves.
   */
  needed: number;
  /**
   * How long, in seconds, a decision waits when something about it is unusual.
   */
  wait: bigint;
}

/**
 * What a signer wants the vault to do.
 */
 export type Action =
  { tag: "Pay"; values: readonly [Payment] };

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
 * One of the people who control the vault.
 */
export interface Signer {
  /**
   * Checks the sentences they sign. Given separately because an account's own key can be
   * switched off, so it can't be assumed from the address.
   */
  key: Uint8Array;
  name: string;
  /**
   * Asks questions with this wallet's authorisation.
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
  { tag: "Asked"; values: void } |
  /**
   * Enough answers matched, but something was unusual. Holds the time the wait ends.
   */
  { tag: "Waiting"; values: readonly [Action, bigint] } |
  { tag: "Paid"; values: readonly [Payment] } |
  /**
   * Too few answers matched. Nothing moved.
   */
  { tag: "NoMatch"; values: void };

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
  rules: Rules;
  signers: Array<Signer>;
}

/**
 * Every way the vault can refuse a call.
 */
export const Error = {
  /**
   * A vault needs between 3 and 15 signers.
   */
  1 : { message: "WrongNumberOfSigners" },
  /**
   * The number needed must be at least two, over half of the signers, and fewer than all of them.
   */
  2 : { message: "WrongNumberNeeded" },
  /**
   * The wait must be between one minute and 14 days.
   */
  3 : { message: "WrongWait" },
  /**
   * Names, labels and codes may only use plain characters, so a signed sentence has one meaning.
   */
  4 : { message: "TextNotAllowed" },
  /**
   * Two signers, assets or payees share a name, or two signers share a wallet or a key.
   */
  5 : { message: "Duplicate" },
  /**
   * A vault needs at least one asset, and each may have at most 18 decimals.
   */
  6 : { message: "AssetNotSupported" },
  /**
   * A vault can't be its own payee.
   */
  7 : { message: "PayeeNotAllowed" },
  /**
   * Only a signer of this vault can do this.
   */
  20 : { message: "NotASigner" },
  /**
   * A question must open between one minute and 14 days from now.
   */
  21 : { message: "WrongOpeningTime" },
  /**
   * There is no question with this number.
   */
  22 : { message: "NoSuchQuestion" },
  /**
   * Answers close 30 seconds before they open.
   */
  23 : { message: "SealingClosed" },
  /**
   * This signer has already answered. An answer can't be changed.
   */
  24 : { message: "AlreadySealed" },
  /**
   * The locked copy of an answer is empty or too long.
   */
  25 : { message: "WrongLockedSize" },
  /**
   * It isn't time to open the answers yet.
   */
  40 : { message: "TooEarly" },
  /**
   * This question has already been decided.
   */
  41 : { message: "AlreadyDecided" },
  /**
   * The same signer's answer was passed twice.
   */
  42 : { message: "AnswerRepeated" },
  /**
   * This signer didn't seal an answer to this question.
   */
  43 : { message: "NothingSealed" },
  /**
   * The answer isn't the one this signer sealed.
   */
  44 : { message: "NotWhatWasSealed" },
  /**
   * The payee isn't in the vault's book.
   */
  45 : { message: "UnknownPayee" },
  /**
   * The vault doesn't hold this asset.
   */
  46 : { message: "UnknownAsset" },
  /**
   * An amount must be more than zero.
   */
  47 : { message: "WrongAmount" },
  /**
   * Some answers haven't been opened yet, and they could still change the result.
   */
  48 : { message: "AnswersMissing" },
  /**
   * Nobody opened this question in time. Nothing moved, and it has to be asked again.
   */
  49 : { message: "TooLate" },
  /**
   * The token refused the payment. The vault may not hold enough, or the payee may not be able to
   * receive this asset yet. Nothing was recorded, so it can be tried again.
   */
  50 : { message: "PaymentFailed" }
}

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
 * Event: NoMatch
 */
export interface NoMatchEvent {
  name: "NoMatch";
  data: {
    question: number;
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
    export type ContractEvent = PaidEvent | AskedEvent | SealedEvent | NoMatchEvent | WaitingEvent;
    