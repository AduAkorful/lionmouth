import { type ActionView, parseAmount, type QuestionView, type VaultView } from "@lionmouth/shared";

import { isSame } from "../vault/tally.ts";

/** Enough for a demo, and shorter to look at than the seven of real USDC. */
export const CENTS = 2;

/** The front page has no vault behind it. These stand in for one, so it can use the real rings. */
export const PAYEES = ["Acme", "Adom Print", "Volta Power"];
export const VAULT: Pick<VaultView, "id" | "assets" | "payees" | "contracts"> = {
  id: "",
  assets: [{ code: "USDC", token: "", decimals: CENTS, balance: "4820000" }],
  payees: PAYEES.map((name) => ({ name, wallet: name })),
  contracts: [],
};
export const LABEL = "Invoice 1042";
const NEEDED = 2;

type Payment = Extract<ActionView, { kind: "pay" }>;

/** `amount` is what someone typed, such as "12.50". */
export const usdc = (payee: string, amount: string): Payment => ({
  kind: "pay",
  payee,
  asset: "USDC",
  amount: String(parseAmount(amount, CENTS) ?? 0n),
});

export function demoQuestion(part: Partial<QuestionView>): QuestionView {
  return {
    id: 1,
    label: LABEL,
    askedBy: "ama",
    opensAt: 0,
    expiresAt: 0,
    status: "asked",
    sealedBy: [],
    signedWithBoth: [],
    answers: [],
    action: null,
    waitsUntil: null,
    stoppedBy: null,
    problem: null,
    short: null,
    history: [],
    former: null,
    ...part,
  };
}

/** Counts three answers the way the vault does. */
export function decide(answers: QuestionView["answers"]): QuestionView {
  const matching = answers.map(({ action }) =>
    answers.filter((other) => isSame(other.action, action)),
  );
  const best = matching.reduce((a, b) => (b.length > a.length ? b : a));
  return demoQuestion({
    answers,
    sealedBy: answers.map(({ signer }) => signer),
    status: best.length < NEEDED ? "no-match" : best.length === answers.length ? "done" : "waiting",
    action: best.length < NEEDED ? null : best[0]!.action,
  });
}
