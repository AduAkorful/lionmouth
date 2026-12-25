import {
  accountKey,
  type Action,
  type Answer,
  ASSETS,
  type Call,
  type Change as VaultChange,
  flawInAction,
  flawInAnswer,
  hashSentence,
  type Key,
  type Payee,
  type Payment,
  hybridKey,
  KEY_SENTENCE,
  quantumSafeKey,
  signedByBoth,
  type Question,
  sealAnswer,
  type Seal,
  type SealedAnswer,
  type Settings,
  type Signer,
  type SignSentence,
  type Status,
  writeSentence,
} from "@lionmouth/shared";
import { Keypair, scValToNative, StrKey, xdr } from "@stellar/stellar-sdk";

import {
  type OfflineDrand,
  offlineDrand,
  PUBLISHED_AT,
} from "../../../packages/shared/test/drand.ts";
import { NotAVault, Refused, Unavailable } from "../src/errors.ts";
import type { Change, Changes, News } from "../src/stellar/changes.ts";
import type { NewVault } from "../src/stellar/network.ts";
import type { QuestionState, Reader, VaultStanding, VaultTerms } from "../src/stellar/reader.ts";
import type {
  BeforeSending,
  CreatedVault,
  Forwarded,
  Sender,
  Sent,
} from "../src/stellar/sender.ts";
import type { Wallets } from "../src/stellar/wallets.ts";

export const VAULT = StrKey.encodeContract(new Uint8Array(32).fill(7));
export const OPENS_AT = PUBLISHED_AT;
export const WAIT = 3_600;
export const DAY = 86_400;
/** For this long, nothing is settled while an answer is left out, and nobody can give up on it. */
export const HEAD_START = 600;
/** The assets Lionmouth knows, and their real tokens. */
export const [XLM, USDC] = ASSETS.map(({ code, token }) => ({ code, token })) as [
  { code: string; token: string },
  { code: string; token: string },
];
/** Yaw isn't a signer, but can become one. */
export const keys = {
  Ama: Keypair.random(),
  Kofi: Keypair.random(),
  Esi: Keypair.random(),
  Yaw: Keypair.random(),
};
export type Name = keyof typeof keys;
export const EVERYONE: Name[] = ["Ama", "Kofi", "Esi"];
export const PAYMENT: Payment = { payee: "Acme", asset: "USDC", amount: 50_000_000_000n };
export const pay = (change: Partial<Payment> = {}): Action => ({
  tag: "Pay",
  values: [{ ...PAYMENT, ...change }],
});
export const POOL = StrKey.encodeContract(new Uint8Array(32).fill(8));
/** `set_fee` with one number, 200. */
export const call = (change: Partial<Call> = {}): Action => ({
  tag: "Call",
  values: [
    {
      contract: "Pool",
      function: "set_fee",
      names: ["bps"],
      args: Buffer.from("00000010000000010000000100000003000000c8", "hex"),
      money: [],
      ...change,
    },
  ],
});
export const change = (change: VaultChange): Action => ({ tag: "Change", values: [change] });
export const signerOf = (name: Name): Signer => ({
  name,
  wallet: keys[name].publicKey(),
  key: accountKey(keys[name].publicKey()),
});
export const quantumOf = (name: Name) => quantumSafeKey(keys[name].signMessage(KEY_SENTENCE));
/** Esi answers with a quantum-safe key as well. The others only do once a change gives them one. */
export const quantum = quantumOf("Esi");
const signs = (name: Name, { tag }: Key): SignSentence =>
  tag === "Hybrid"
    ? async (sentence) => signedByBoth(keys[name].signMessage(sentence), quantumOf(name), sentence)
    : async (sentence) => ({ tag, values: [keys[name].signMessage(sentence)] });

const settings: Settings = {
  name: "Studio money",
  signers: EVERYONE.map((name) => ({
    ...signerOf(name),
    ...(name === "Esi" && { key: hybridKey(keys.Esi.publicKey(), quantum.fingerprint) }),
  })),
  rules: { needed: 2, wait: BigInt(WAIT) },
  assets: [{ ...USDC, decimals: 7 }],
  contracts: [{ name: "Pool", address: POOL }],
};
const payees: Payee[] = [{ name: "Acme", wallet: VAULT }];

/** One of the vault's own refusals. */
const refusal = (code: string) => new Refused(code, `The vault said ${code}.`);

type Questions = Map<number, Omit<QuestionState, "ledger">>;

interface FakeVault extends Omit<VaultTerms, "ledger"> {
  balance: bigint;
  questions: Questions;
  /** The newest question when the signers last changed. */
  calledOff?: number;
}

/** What a reader sees of one moment. */
interface Moment {
  ledger: number;
  vaults: Map<string, FakeVault>;
}

/** An address that no vault has yet. */
export const newAddress = () => StrKey.encodeContract(Keypair.random().rawPublicKey());

/**
 * Stands in for Stellar. Its vaults follow the rules in the contract's `questions.rs`, in the same
 * order, but signers can object as often as they like. Most tests only use the first one, `VAULT`. It can be told to fail at any moment.
 */
export class FakeStellar implements Reader, Sender, Changes {
  now_ = OPENS_AT - 600;
  ledger = 1_000;
  readonly #first: FakeVault = {
    settings,
    payees,
    balance: 100_000_000_000n,
    questions: new Map(),
  };
  /** The other vaults, by address. */
  readonly others = new Map<string, FakeVault>();
  readonly changes: Change[] = [];
  readonly drand: OfflineDrand;
  /** Every account that was opened, and with how much. */
  readonly accounts = new Map<string, bigint>();
  /** What the pool paid out, and to whom. */
  readonly given: { to: string; units: bigint }[] = [];
  /** Money that left the vault, payment by payment. */
  readonly paid: Payment[] = [];
  /** Each call that was made, by its function's name. */
  readonly called: string[] = [];
  /** Why the contract refuses to be called, if it does. */
  contractSays: string | null = null;
  /** How often each function was called. */
  readonly calls = {
    check: 0,
    terms: 0,
    standing: 0,
    question: 0,
    lastChange: 0,
    forward: 0,
    open: 0,
    run: 0,
    create: 0,
    since: 0,
  };
  /** What signers signed, by the text that stands for the transaction. */
  readonly #signed = new Map<string, () => Forwarded>();
  /** Set these to make a function fail. */
  readerDown = false;
  loseReplies = false;
  accountsRefused = false;
  sealsRefused = false;
  /** The server we read from is stuck at this moment. */
  #stuck: Moment | null = null;

  /** For the people we play ourselves. */
  readonly wallets: Wallets = {
    openAccounts: async (balances) => {
      if (this.accountsRefused) throw new Unavailable("The accounts weren't opened.");
      for (const [account, units] of balances) this.accounts.set(account, units);
    },
    ask: async (vault, by, label, opensAt) =>
      this.sign(() => this.#ask(vault, by.publicKey(), label, opensAt)),
    seal: async (vault, by, { id }, signer, sealed) => {
      if (this.sealsRefused) throw new Unavailable("Stellar didn't test-run this call.");
      this.#checkSignature(vault, signer, sealed);
      if (signer !== by.publicKey()) throw refusal("NotAuthorised");
      return this.sign(() => this.#seal(vault, id, signer, sealed), id);
    },
    stop: async (vault, by, question) =>
      this.sign(() => this.#stop(vault, question, by.publicKey()), question),
    deposit: async (vault, by, _, units) =>
      this.sign(() => {
        const [held, holder] = [this.accounts.get(by.publicKey()) ?? 0n, this.#at(vault)];
        if (held < units) throw refusal("PaymentFailed");
        this.accounts.set(by.publicKey(), held - units);
        holder.balance += units;
        this.ledger += 1;
        return "tx-deposit";
      }),
  };

  constructor(drand: OfflineDrand = offlineDrand()) {
    this.drand = drand;
  }

  clock = () => this.now_;

  get questions(): Questions {
    return this.#first.questions;
  }
  get balance(): bigint {
    return this.#first.balance;
  }
  set balance(balance: bigint) {
    this.#first.balance = balance;
  }
  /** The settings and payees of the first vault, as they are now. */
  get lists(): Omit<VaultTerms, "ledger"> {
    const { settings, payees } = this.#first;
    return { settings, payees };
  }

  #at(vault: string): FakeVault {
    const found = vault === VAULT ? this.#first : this.others.get(vault);
    if (!found) throw new NotAVault();
    return found;
  }

  ask(opensAt = OPENS_AT, label = "Invoice 1042"): number {
    this.#ask(VAULT, keys.Ama.publicKey(), label, opensAt);
    return this.questions.size;
  }

  #ask(vault: string, signer: string, label: string, opensAt: number): string {
    const { questions } = this.#at(vault);
    if (opensAt < this.now_ + 60 || opensAt > this.now_ + 14 * DAY) {
      throw refusal("WrongOpeningTime");
    }
    const id = questions.size + 1;
    const question: Question = {
      id,
      label,
      asked_by: signer,
      opens_at: BigInt(opensAt),
      status: { tag: "Asked", values: undefined },
      answers: [],
    };
    questions.set(id, { question, seals: new Map() });
    return this.#announce(vault, id, "asked", signer);
  }

  async prepare(id: number, name: Name, action = pay()): Promise<Seal> {
    const signer = this.lists.settings.signers.find((signer) => signer.name === name)!;
    const { hash, locked } = await sealAnswer({
      vault: VAULT,
      ...this.lists,
      question: this.questions.get(id)!.question,
      signer,
      action,
      sign: signs(name, signer.key),
      drand: this.drand,
    });
    return { hash, locked };
  }

  async sealAll(id: number, names: Name[], action = pay()): Promise<void> {
    for (const name of names) this.seal(id, name, await this.prepare(id, name, action));
  }

  /** What a signer does with their own wallet, here and in `ask` and `stop`. */
  seal(id: number, name: Name, seal: Seal): string {
    return this.#seal(VAULT, id, keys[name].publicKey(), seal);
  }

  #seal(vault: string, id: number, signer: string, seal: Seal): string {
    const { question, seals } = this.#at(vault).questions.get(id)!;
    if (question.status.tag !== "Asked" || this.now_ + 30 >= Number(question.opens_at)) {
      throw refusal("SealingClosed");
    }
    if (seals.has(signer)) throw refusal("AlreadySealed");
    seals.set(signer, seal);
    return this.#announce(vault, id, "sealed", signer);
  }

  /** Money that comes in is not announced. */
  deposit(amount: bigint): string {
    this.balance += amount;
    this.ledger += 1;
    return "tx-deposit";
  }

  /** A transaction that does this once, however often it is sent. */
  sign(call: () => string, question: number | null = null): string {
    const signed = Buffer.from(`transaction ${this.#signed.size}`).toString("base64");
    let sent: Forwarded | undefined;
    this.#signed.set(
      signed,
      () => (sent ??= { transaction: call(), ledger: this.ledger, question }),
    );
    return signed;
  }

  /** From now on the server we read from is behind, until it catches up. */
  fallBehind(): void {
    const all = [[VAULT, this.#first], ...this.others] as const;
    this.#stuck = structuredClone({ ledger: this.ledger, vaults: new Map(all) });
  }

  catchUp(): void {
    this.#stuck = null;
  }

  /** Swaps a locked copy for something unreadable, which its signer could have sealed as well. */
  spoil(id: number, name: Name): void {
    const seal = this.questions.get(id)!.seals.get(keys[name].publicKey())!;
    seal.locked = new TextEncoder().encode("spoiled");
  }

  async check(vault: string): Promise<void> {
    this.#read("check");
    this.#at(vault);
  }

  async terms(vault = VAULT): Promise<VaultTerms> {
    this.#read("terms");
    const { ledger } = this.#stuck ?? this;
    const { settings, payees } = this.#stuck?.vaults.get(vault) ?? this.#at(vault);
    return { settings, payees, ledger };
  }

  async standing(vault: string, tokens: readonly string[]): Promise<VaultStanding> {
    this.#read("standing");
    const { ledger } = this.#stuck ?? this;
    const { balance, questions } = this.#stuck?.vaults.get(vault) ?? this.#at(vault);
    return { latest: questions.size, balances: tokens.map(() => balance), ledger };
  }

  async question(vault: string, id: number): Promise<QuestionState> {
    this.#read("question");
    const { ledger } = this.#stuck ?? this;
    const { questions } = this.#stuck?.vaults.get(vault) ?? this.#at(vault);
    const { question, seals } = questions.get(id)!;
    return { question: { ...question }, seals: new Map(seals), ledger };
  }

  async lastChange(vault: string): Promise<{ question: number; ledger: number }> {
    this.#read("lastChange");
    const { ledger } = this.#stuck ?? this;
    const { calledOff = 0 } = this.#stuck?.vaults.get(vault) ?? this.#at(vault);
    return { question: calledOff, ledger };
  }

  async open(vault: string, id: number, answers: Answer[]): Promise<Sent> {
    this.calls.open += 1;
    const terms = this.#at(vault);
    const { question, seals } = terms.questions.get(id)!;
    const { tag } = question.status;
    if (tag !== "Asked" && tag !== "Waiting") throw refusal("AlreadyDecided");
    const opensAt = Number(question.opens_at);
    if (this.now_ < opensAt) throw refusal("TooEarly");
    const extra = tag === "Waiting" ? Number(terms.settings.rules.wait) : 0;
    if (this.now_ >= opensAt + DAY + extra) throw refusal("TooLate");
    for (const [i, answer] of answers.entries()) {
      const repeated = answers.slice(i + 1).some(({ signer }) => signer === answer.signer);
      if (repeated) throw refusal("AnswerRepeated");
      check(vault, terms, question, seals, answer);
    }

    const status = this.#decide(vault, question, answers, seals.size);
    const kind =
      status.tag === "Done"
        ? this.#act(terms, status.values[0])
        : status.tag === "Waiting"
          ? "waiting"
          : "no-match";
    question.status = status;
    question.answers = answers;
    return this.#reply(this.#announce(vault, id, kind, null));
  }

  async run(vault: string, id: number): Promise<Sent> {
    this.calls.run += 1;
    const { question } = this.#at(vault).questions.get(id)!;
    if (question.status.tag !== "Waiting") throw refusal("NotWaiting");
    const [action, until] = question.status.values;
    if (this.now_ < Number(until)) throw refusal("StillWaiting");
    if (this.now_ >= Number(until) + DAY) throw refusal("TooLate");
    const kind = this.#act(this.#at(vault), action);
    question.status = { tag: "Done", values: [action] };
    return this.#reply(this.#announce(vault, id, kind, null));
  }

  stop(id: number, name: Name): string {
    return this.#stop(VAULT, id, keys[name].publicKey());
  }

  #stop(vault: string, id: number, signer: string): string {
    const { question } = this.#at(vault).questions.get(id)!;
    const { status } = question;
    if (status.tag === "Waiting") {
      question.status = { tag: "Stopped", values: [status.values[0], signer] };
    } else if (status.tag === "Asked") {
      if (this.now_ < Number(question.opens_at) + HEAD_START) throw refusal("TooEarly");
      question.status = { tag: "Abandoned", values: [signer] };
    } else {
      throw refusal("NotWaiting");
    }
    return this.#announce(vault, id, "stopped", signer);
  }

  async forward(_: string, __: readonly string[], signed: string): Promise<Forwarded> {
    this.calls.forward += 1;
    return this.#signed.get(signed)!();
  }

  async create(vault: NewVault, beforeSending: BeforeSending): Promise<CreatedVault> {
    this.calls.create += 1;
    const [address, state] = [newAddress(), construct(vault)];
    beforeSending(address, this.now_ + 30);
    this.others.set(address, { ...state, balance: 0n, questions: new Map() });
    return { vault: address, transaction: this.#reply("tx-created").transaction };
  }

  addVault(vault: NewVault): string {
    const address = newAddress();
    this.others.set(address, { ...construct(vault), balance: 0n, questions: new Map() });
    return address;
  }

  async now(): Promise<string> {
    return String(this.changes.length);
  }

  async since(vaults: readonly string[], bookmark: string | null): Promise<News> {
    this.#read("since");
    const changes = this.changes.slice(Number(bookmark ?? 0));
    return { changes: changes.filter((c) => vaults.includes(c.vault)), bookmark: await this.now() };
  }

  #checkSignature(vault: string, wallet: string, { hash, signature }: SealedAnswer): void {
    const key = this.#at(vault).settings.signers.find((signer) => signer.wallet === wallet)?.key;
    if (!key) throw refusal("NotASigner");
    if (key.tag !== signature.tag) throw refusal("WrongKey");
    if (signature.tag !== "Ed25519") throw new Error("These wallets have an ordinary key.");
    const [signed] = signature.values;
    if (!Keypair.fromPublicKey(wallet).verify(Buffer.from(hash), Buffer.from(signed))) {
      throw refusal("WrongSignature");
    }
  }

  #act(vault: FakeVault, action: Action): "paid" | "called" | "changed" {
    if (action.tag === "Change") {
      // Checked again, because the lists may have changed while it waited.
      if (flawInAction({ vault: VAULT, ...vault }, action)) throw refusal("Duplicate");
      make(vault, action.values[0]);
      return "changed";
    }
    if (action.tag === "Pay") {
      const [payment] = action.values;
      if (!vault.payees.some(({ name }) => name === payment.payee)) throw refusal("UnknownPayee");
      if (payment.amount > vault.balance) throw refusal("PaymentFailed");
      vault.balance -= payment.amount;
      this.paid.push(payment);
      return "paid";
    }
    const [{ function: name, money, args }] = action.values;
    const leaves = money.reduce((sum, { amount }) => sum + amount, 0n);
    const [, , units, to] = scValToNative(xdr.ScVal.fromXDR(Buffer.from(args))) as unknown[];
    // A pool takes what its arguments say, and the vault only allows what the answers name.
    const says = name === "deposit" && units !== leaves ? "Auth, InvalidAction" : this.contractSays;
    if (says !== null || leaves > vault.balance) {
      throw new Refused("CallFailed", "The vault said CallFailed.", says);
    }
    vault.balance -= leaves;
    if (name === "withdraw") this.given.push({ to: to as string, units: units as bigint });
    this.called.push(name);
    return "called";
  }

  /** The call went through, whether or not anyone hears of it. */
  #reply(transaction: string): Sent {
    if (this.loseReplies) throw new Unavailable("Stellar's servers stopped answering.");
    return { transaction, ledger: this.ledger };
  }

  #decide(
    vault: string,
    { status, answers: shown, opens_at }: Question,
    answers: readonly Answer[],
    sealed: number,
  ): Extract<Status, { tag: "Done" | "Waiting" | "NoMatch" }> {
    const lists = this.#at(vault);
    const { rules, signers } = lists.settings;
    const verdict = decide(rules.needed, signers.length, sealed, answers);
    const hidden = answers.length < sealed;
    const action = "action" in verdict ? verdict.action : null;
    if (verdict.tag === "Agreed" && verdict.action.tag !== "Change") {
      return { tag: "Done", values: [verdict.action] };
    }
    if (status.tag === "Waiting") {
      if (action && addsTo(shown, answers)) return status;
      throw refusal("AlreadyDecided");
    }
    if (verdict.tag === "Undecided") throw refusal("AnswersMissing");
    if (action?.tag === "Change") {
      if (flawInAction({ vault, ...lists }, action)) throw refusal("Duplicate");
      return { tag: "Waiting", values: [action, BigInt(this.now_) + rules.wait] };
    }
    if (hidden && this.now_ < Number(opens_at) + HEAD_START) throw refusal("AnswersMissing");
    if (verdict.tag === "NoMatch") return { tag: "NoMatch", values: undefined };
    return { tag: "Waiting", values: [verdict.action, BigInt(this.now_) + rules.wait] };
  }

  #announce(vault: string, question: number, kind: Change["kind"], signer: string | null): string {
    const id = String(this.changes.length).padStart(4, "0");
    this.ledger += 1;
    this.changes.push({
      id,
      vault,
      question,
      kind,
      signer,
      transaction: `tx-${id}`,
      ledger: this.ledger,
      at: this.now_,
    });
    return `tx-${id}`;
  }

  #read(name: "check" | "terms" | "standing" | "question" | "lastChange" | "since"): void {
    this.calls[name] += 1;
    if (this.readerDown) throw new Error("fetch failed");
  }
}

/** What the contract's `changes.rs` does. */
function make(vault: FakeVault, change: VaultChange): void {
  const { settings, payees, questions } = vault;
  const [first, second] = change.values;
  switch (change.tag) {
    case "AddPayee":
      vault.payees = [...payees, change.values[0]];
      return;
    case "RemovePayee":
      vault.payees = payees.filter(({ name }) => name !== first);
      return;
    case "AddContract":
      vault.settings = { ...settings, contracts: [...settings.contracts, change.values[0]] };
      return;
    case "RemoveContract":
      vault.settings = {
        ...settings,
        contracts: settings.contracts.filter(({ name }) => name !== first),
      };
      return;
    case "AddSigner":
      vault.settings = { ...settings, signers: [...settings.signers, change.values[0]] };
      break;
    case "RemoveSigner":
      vault.settings = {
        ...settings,
        signers: settings.signers.filter(({ name }) => name !== first),
      };
      break;
    case "ReplaceSigner":
      vault.settings = {
        ...settings,
        signers: settings.signers.map((one) => (one.name === first ? change.values[1] : one)),
      };
  }
  if (typeof second === "number") {
    vault.settings.rules = { ...settings.rules, needed: second };
  }
  vault.calledOff = questions.size;
  for (const { question } of questions.values()) {
    const { tag } = question.status;
    if (tag === "Asked" || tag === "Waiting") {
      question.status = { tag: "CalledOff", values: undefined };
    }
  }
}

/** The vault's constructor. It takes any token under any code. */
function construct({ assets, payees, ...rest }: NewVault): Omit<VaultTerms, "ledger"> {
  if (payees.length + rest.contracts.length === 0) throw refusal("NothingToDo");
  return {
    settings: { ...rest, assets: assets.map((asset) => ({ ...asset, decimals: 7 })) },
    payees,
  };
}

type Verdict =
  | { tag: "Agreed"; action: Action }
  | { tag: "Unusual"; action: Action }
  | { tag: "NoMatch" }
  | { tag: "Undecided" };

/** What the contract's `tally.rs` does. */
function decide(
  needed: number,
  signers: number,
  sealed: number,
  opened: readonly Answer[],
): Verdict {
  const actions = opened.map(({ action }) => text(action));
  const matching = actions.map((one) => actions.filter((other) => other === one).length);
  const most = Math.max(0, ...matching);
  if (most >= needed) {
    const { action } = opened[matching.indexOf(most)]!;
    return { tag: most === signers ? "Agreed" : "Unusual", action };
  }
  return { tag: most + sealed - opened.length < needed ? "NoMatch" : "Undecided" };
}

/** Whether an answer is one the vault could act on, and the one that its signer sealed. */
function check(
  vault: string,
  lists: FakeVault,
  { id, label }: Question,
  seals: ReadonlyMap<string, Seal>,
  answer: Answer,
): void {
  const { settings } = lists;
  const signer = settings.signers.find(({ wallet }) => wallet === answer.signer);
  if (!signer) throw refusal("NotASigner");
  const seal = seals.get(answer.signer);
  if (!seal) throw refusal("NothingSealed");
  if (flawInAnswer({ vault, ...lists }, answer.action)) throw refusal("UnknownPayee");
  const sentence = writeSentence({
    label,
    signer: signer.name,
    question: id,
    vault,
    action: answer.action,
    assets: settings.assets,
    secret: answer.secret,
  });
  if (text(hashSentence(sentence)) !== text(seal.hash)) throw refusal("NotWhatWasSealed");
}

/** Whether these are the answers already shown, and at least one more. */
function addsTo(shown: readonly Answer[], answers: readonly Answer[]): boolean {
  const after = answers.map(text);
  return after.length > shown.length && shown.every((answer) => after.includes(text(answer)));
}

/** Text to compare values by. */
function text(value: unknown): string {
  return JSON.stringify(value, (_, part: unknown) => {
    if (part instanceof Uint8Array) return Buffer.from(part).toString("hex");
    return typeof part === "bigint" ? part.toString() : part;
  });
}
