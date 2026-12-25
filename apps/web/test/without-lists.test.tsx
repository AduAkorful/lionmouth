import type { QuestionView, VaultView } from "@lionmouth/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { demoQuestion } from "../src/landing/demo-question.ts";
import { TermsTable } from "../src/setup/terms-table.tsx";
import { AllowedScreen } from "../src/vault/allowed-screen.tsx";
import { AskScreen } from "../src/vault/ask-screen.tsx";
import { RequestsScreen } from "../src/vault/requests-screen.tsx";
import { RulesScreen } from "../src/vault/rules-screen.tsx";
import { needsFirstStep } from "../src/vault/tally.ts";
import { hereFor, VaultContext } from "../src/vault/vault-context.tsx";

vi.stubGlobal("location", { origin: "https://lionmouth.example", pathname: "/", search: "" });
vi.mock("../src/account/account-context.tsx", () => ({
  useAccount: () => ({ signTransaction: vi.fn() }),
}));

const signer = (name: string) => ({
  name,
  wallet: `G${name}`,
  key: { ordinary: "aa", quantumSafe: null },
});
/** A multisig that was made without a payee or a contract. */
const bare: VaultView = {
  id: "C1",
  name: "Studio money",
  needed: 2,
  wait: 3_600,
  signers: ["Ama", "Kofi", "Esi"].map(signer),
  questions: [],
  assets: [{ code: "XLM", token: "CXLM", decimals: 7, balance: "0" }],
  payees: [],
  contracts: [],
};
const withPayee = { ...bare, payees: [{ name: "Acme", wallet: "GAcme" }] };

const page = (screen: ReactElement, vault = bare, wallet: string | null = "GAma") =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <VaultContext value={hereFor(vault, wallet)}>{screen}</VaultContext>
    </QueryClientProvider>,
  );
const asked = (status: QuestionView["status"]) => demoQuestion({ status, opensAt: 4e9 });
const asks = (html: string) => [...html.matchAll(/href="(\/ask[^"]*)"/g)].map(([, to]) => to);

describe("a multisig with nobody to pay and nothing to call", () => {
  it("leads its signers to the first payee, and once", () => {
    const html = page(<RequestsScreen />);
    expect(html).toContain("It can&#x27;t pay anyone yet");
    expect(asks(html)).toEqual(["/ask?about=change"]);
    // Money can come in at any time, but it isn't what to do first.
    expect(html).not.toContain("The multisig is empty");
    expect(page(<RequestsScreen />, withPayee)).toContain("The multisig is empty");
  });

  it("offers nothing to do to someone who isn't a signer", () => {
    const html = page(<RequestsScreen />, bare, null);
    expect(html).toContain("Its signers haven&#x27;t added a payee or a contract.");
    expect(asks(html)).toEqual([]);
  });

  it("says so until someone asks, and again if nothing came of it", () => {
    const after = (...questions: QuestionView[]) => needsFirstStep({ ...bare, questions });
    expect(after()).toBe(true);
    expect(after(asked("asked"))).toBe(false);
    expect(after(asked("waiting"), asked("no-match"))).toBe(false);
    expect(after(asked("no-match"))).toBe(true);
    expect(needsFirstStep({ ...withPayee, questions: [asked("no-match")] })).toBe(false);
  });

  it("can only be asked for a change", () => {
    expect(page(<AskScreen />)).toContain("What should change?");
    expect(page(<AskScreen />, withPayee)).toContain("What needs paying?");
  });

  it("says what that means, in its rules, on its list and to whoever joins", () => {
    const rules = page(<RulesScreen />);
    expect(rules).toContain("No money can leave yet");
    expect(rules).not.toContain("Payments only go to its payees");
    expect(page(<RulesScreen />, withPayee)).not.toContain("No money can leave yet");
    expect(page(<AllowedScreen />)).toContain("There is nobody on it now.");

    const terms = { ...bare, signers: [], assets: ["XLM"] };
    const words = "Nobody, until the signers add a payee or a contract";
    expect(page(<TermsTable terms={terms} />)).toContain(words);
    expect(page(<TermsTable terms={{ ...terms, payees: withPayee.payees }} />)).not.toContain(
      words,
    );
  });
});
