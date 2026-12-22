import {
  type Answer,
  type Payment,
  type Question,
  sealAnswer,
  type Seal,
  type Settings,
  type Status,
} from "@lionmouth/shared";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

import { offlineDrand, PUBLISHED_AT } from "../../../packages/shared/test/drand.ts";
import { NotAVault, Refused, Unavailable } from "../src/errors.ts";
import type { Change, Changes, News } from "../src/stellar/changes.ts";
import type { QuestionState, Reader, VaultState } from "../src/stellar/reader.ts";
import type { Sender, SignedSeal } from "../src/stellar/sender.ts";

export const VAULT = StrKey.encodeContract(new Uint8Array(32).fill(7));
export const OPENS_AT = PUBLISHED_AT;
export const WAIT = 3_600;
export const keys = { Ama: Keypair.random(), Kofi: Keypair.random(), Esi: Keypair.random() };
export type Name = keyof typeof keys;
export const PAYMENT: Payment = { payee: "Acme", asset: "USDC", amount: 50_000_000_000n };

const settings: Settings = {
  signers: Object.entries(keys).map(([name, key]) => ({
    name,
    wallet: key.publicKey(),
    key: key.rawPublicKey(),
  })),
  rules: { needed: 2, wait: BigInt(WAIT) },
  assets: [{ code: "USDC", token: VAULT, decimals: 7 }],
};

/**
 * Stands in for Stellar and one vault on it. It follows the contract's rules closely enough to be
 * opened, and can be told to fail at any moment.
 */
export class FakeStellar implements Reader, Sender, Changes {
  now_ = OPENS_AT - 600;
  balance = 100_000_000_000n;
  readonly questions = new Map<number, QuestionState>();
  readonly changes: Change[] = [];
  readonly drand = offlineDrand();
  /** Money that left the vault, payment by payment. */
  readonly paid: Payment[] = [];
  /** How often each function was called. */
  readonly calls = { check: 0, vault: 0, question: 0, seal: 0, open: 0, since: 0 };
  /** Set these to make a function fail. */
  readerDown = false;
  loseReplies = false;

  clock = () => this.now_;

  ask(id = this.questions.size + 1): number {
    const question: Question = {
      id,
      label: "Invoice 1042",
      asked_by: keys.Ama.publicKey(),
      opens_at: BigInt(OPENS_AT),
      status: { tag: "Asked", values: undefined },
      answers: [],
    };
    this.questions.set(id, { question, seals: new Map() });
    this.#announce(id, "asked", keys.Ama.publicKey());
    return id;
  }

  async prepare(id: number, name: Name, payment = PAYMENT): Promise<SignedSeal> {
    const { hash, signature, locked } = await sealAnswer({
      vault: VAULT,
      settings,
      question: this.questions.get(id)!.question,
      signer: settings.signers.find((signer) => signer.name === name)!,
      payment,
      signMessage: async (sentence) => keys[name].signMessage(sentence),
      drand: this.drand,
    });
    return { signer: keys[name].publicKey(), hash, signature, locked };
  }

  async sealAll(id: number, names: Name[], payment = PAYMENT): Promise<void> {
    for (const name of names) await this.seal(VAULT, id, await this.prepare(id, name, payment));
  }

  /** Swaps a locked copy for something unreadable, as a hacked relay could. */
  spoil(id: number, name: Name): void {
    const seal = this.questions.get(id)!.seals.get(keys[name].publicKey())!;
    seal.locked = new TextEncoder().encode("spoiled");
  }

  async check(vault: string): Promise<void> {
    this.#read("check");
    if (vault !== VAULT) throw new NotAVault();
  }

  async vault(): Promise<VaultState> {
    this.#read("vault");
    return {
      settings,
      payees: [{ name: "Acme", wallet: VAULT }],
      latest: this.questions.size,
      balances: [this.balance],
    };
  }

  async question(_: string, id: number): Promise<QuestionState> {
    this.#read("question");
    const { question, seals } = this.questions.get(id)!;
    return { question: { ...question }, seals: new Map(seals) };
  }

  async seal(_: string, id: number, { signer, hash, locked }: SignedSeal): Promise<string> {
    this.calls.seal += 1;
    const { seals } = this.questions.get(id)!;
    if (seals.has(signer)) throw new Refused("AlreadySealed", "This signer has already answered.");
    seals.set(signer, { hash, locked } satisfies Seal);
    return this.#announce(id, "sealed", signer);
  }

  async open(_: string, id: number, answers: Answer[]): Promise<string> {
    this.calls.open += 1;
    const { question, seals } = this.questions.get(id)!;
    if (question.status.tag !== "Asked") throw new Refused("AlreadyDecided", "Already decided.");
    const status = this.#decide(answers, seals.size);
    if (status.tag === "Paid") {
      const [payment] = status.values;
      if (payment.amount > this.balance) {
        throw new Refused("PaymentFailed", "The token refused the payment.");
      }
      this.balance -= payment.amount;
      this.paid.push(payment);
    }
    question.status = status;
    question.answers = answers;
    const kinds = {
      Paid: "paid",
      Waiting: "waiting",
      NoMatch: "no-match",
      Asked: "asked",
    } as const;
    const transaction = this.#announce(id, kinds[status.tag], null);
    if (this.loseReplies) throw new Unavailable("Stellar's servers stopped answering.");
    return transaction;
  }

  async forward(): Promise<string> {
    return this.#announce(this.ask(), "asked", null);
  }

  async now(): Promise<string> {
    return String(this.changes.length);
  }

  async since(vaults: readonly string[], bookmark: string | null): Promise<News> {
    this.#read("since");
    const changes = this.changes.slice(Number(bookmark ?? 0));
    return { changes: changes.filter((c) => vaults.includes(c.vault)), bookmark: await this.now() };
  }

  #decide(answers: Answer[], sealed: number): Status {
    const { needed } = settings.rules;
    const said = answers.map((answer) => JSON.stringify(answer.action.values[0], text));
    const best = answers.find((_, i) => said.filter((s) => s === said[i]).length >= needed);
    if (best) {
      const agreed = said.length === sealed && new Set(said).size === 1;
      if (agreed) return { tag: "Paid", values: best.action.values };
      return { tag: "Waiting", values: [best.action, BigInt(this.now_ + WAIT)] };
    }
    const missing = sealed - answers.length;
    if (this.now_ < OPENS_AT + WAIT && missing > 0 && sealed >= needed) {
      throw new Refused("AnswersMissing", "Some answers haven't been opened yet.");
    }
    return { tag: "NoMatch", values: undefined };
  }

  #announce(question: number, kind: Change["kind"], signer: string | null): string {
    const id = String(this.changes.length).padStart(4, "0");
    this.changes.push({
      id,
      vault: VAULT,
      question,
      kind,
      signer,
      transaction: `tx-${id}`,
      at: this.now_,
    });
    return `tx-${id}`;
  }

  #read(name: "check" | "vault" | "question" | "since"): void {
    this.calls[name] += 1;
    if (this.readerDown) throw new Error("fetch failed");
  }
}

function text(_: string, value: unknown): unknown {
  return typeof value === "bigint" ? value.toString() : value;
}
