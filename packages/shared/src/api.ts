/**
 * What the backend and the app say to each other. Amounts are in the token's smallest unit and
 * written as text, because JSON can't hold large numbers exactly. Times are in seconds since 1970.
 */

/** "expired" means nobody opened the question in time. Nothing moved. */
export type QuestionStatus = "asked" | "waiting" | "paid" | "no-match" | "expired";
export type ChangeKind = "asked" | "sealed" | "waiting" | "paid" | "no-match";

export interface PaymentView {
  payee: string;
  asset: string;
  amount: string;
}

/** Something that happened to a question, and the transaction that proves it. */
export interface ChangeView {
  kind: ChangeKind;
  /** Who asked, or whose answer was sealed. */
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
  /** Empty until the question is opened. */
  answers: { signer: string; payment: PaymentView }[];
  /** What was paid, or is waiting to be. */
  payment: PaymentView | null;
  waitsUntil: number | null;
  /** Why the question hasn't been opened yet, if something is in the way. */
  problem: string | null;
  /** Oldest first. Stellar keeps a week of these, so older ones can be missing. */
  history: ChangeView[];
}

export interface VaultView {
  id: string;
  signers: { name: string; wallet: string; key: string }[];
  /** How many answers must match. */
  needed: number;
  /** How long an unusual payment waits, in seconds. */
  wait: number;
  /** A balance is null if the token didn't answer. */
  assets: { code: string; token: string; decimals: number; balance: string | null }[];
  payees: { name: string; wallet: string }[];
  /** The newest 50, newest first. */
  questions: QuestionView[];
}

export type CallRequest =
  | {
      type: "seal";
      question: number;
      signer: string;
      /** Hex. */
      hash: string;
      /** Hex. */
      signature: string;
      locked: string;
    }
  /** A transaction a signer has already signed, such as asking a question. */
  | { type: "transaction"; transaction: string };

export interface CallReply {
  /** The transaction's hash, or null if the same answer was already sealed. */
  transaction: string | null;
  vault: VaultView;
}

export interface ErrorReply {
  error: {
    /** One of the vault's own refusals, such as "SealingClosed", or one of the backend's. */
    code: string;
    message: string;
  };
}
