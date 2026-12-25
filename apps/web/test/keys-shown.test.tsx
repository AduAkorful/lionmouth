import { isName, type QuestionView, type VaultView } from "@lionmouth/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { peopleIn, peopleOf } from "../src/data/people.ts";
import { demoQuestion } from "../src/landing/demo-question.ts";
import { Names, Seats, SignerRow } from "../src/ui/ring.tsx";
import { keyName } from "../src/vault/ask-screen.tsx";
import { TellNewcomer } from "../src/vault/result-screen.tsx";
import { SealedScreen } from "../src/vault/sealed-screen.tsx";
import { SignedWithBoth } from "../src/vault/signed-with-both.tsx";
import { isAboutChange, leakIn } from "../src/vault/tally.ts";
import { hereAt, hereFor, VaultContext } from "../src/vault/vault-context.tsx";

const signer = (name: string, quantumSafe: string | null) => ({
  name,
  wallet: `G${name}`,
  key: { ordinary: "aa", quantumSafe },
});
/** Kofi and Esi have a quantum-safe key today, and Ama has none. */
const vault: VaultView = {
  id: "C1",
  name: "Studio money",
  needed: 2,
  wait: 3_600,
  signers: [signer("Ama", null), signer("Kofi", "bb"), signer("Esi", "cc")],
  questions: [],
  assets: [],
  payees: [{ name: "Acme", wallet: "GAcme" }],
  contracts: [],
};
const here = hereFor(vault, "GKofi");
const shown = (question: Partial<QuestionView>) =>
  hereAt(here, demoQuestion(question))
    .people.filter(({ hasKey }) => hasKey)
    .map(({ name }) => name);
const marks = (element: ReactElement) =>
  renderToStaticMarkup(element).match(/<title>Quantum-safe key<\/title>/g)?.length ?? 0;

vi.stubGlobal("location", { origin: "https://lionmouth.example", pathname: "/", search: "" });

describe("the mark for a quantum-safe key", () => {
  it("follows whoever has one, in a multisig and in an invite", () => {
    expect(here.people.map(({ hasKey }) => hasKey)).toEqual([false, true, true]);
    const seat = { signature: null, wallet: null };
    const seats = [
      { ...seat, name: "Ama", quantumSafe: null },
      { ...seat, name: "Kofi", wallet: "GKofi", quantumSafe: "bb" },
    ];
    expect(peopleIn(seats, "GKofi")).toMatchObject([
      { name: "Ama", wallet: null, isMe: false, hasKey: false },
      { name: "Kofi", wallet: "GKofi", isMe: true, hasKey: true },
    ]);
    expect(peopleOf([{ name: "Ama", wallet: "GAma" }], null)[0]!.hasKey).toBe(false);
  });

  it("stands wherever their name does", () => {
    const { people } = here;
    expect(marks(<Seats people={people} standing={() => "plain"} />)).toBe(2);
    expect(marks(<SignerRow people={people} standing={() => "signed"} />)).toBe(2);
    expect(marks(<Names people={people} />)).toBe(2);
    const question = demoQuestion({ status: "asked", opensAt: 4e9, expiresAt: 5e9 });
    expect(
      marks(
        <QueryClientProvider client={new QueryClient()}>
          <VaultContext value={here}>
            <SealedScreen question={question} revealed={0} />
          </VaultContext>
        </QueryClientProvider>,
      ),
    ).toBe(2);
  });

  it("is about today for a request that is still open", () => {
    for (const status of ["asked", "waiting"] as const) {
      expect(shown({ status })).toEqual(["Kofi", "Esi"]);
    }
  });

  it("is about how it was signed for one that is over, so a later key doesn't count", () => {
    const sealedBy = ["GAma", "GKofi", "GEsi"];
    for (const status of ["done", "no-match", "stopped", "expired", "called-off"] as const) {
      expect(shown({ status, sealedBy, signedWithBoth: ["GEsi"] })).toEqual(["Esi"]);
      expect(shown({ status, sealedBy })).toEqual([]);
    }
  });

  it("stays with someone who had a key and doesn't sign any more", () => {
    const former = { needed: 2, signers: [signer("Ama", null), signer("Yaw", "dd")] };
    expect(shown({ status: "done", former, signedWithBoth: ["GYaw"] })).toEqual(["Yaw"]);
  });
});

describe("who signed with both keys", () => {
  const say = (question: Partial<QuestionView>) => {
    const asked = demoQuestion({ status: "done", ...question });
    return renderToStaticMarkup(
      <VaultContext value={hereAt(here, asked)}>
        <SignedWithBoth question={asked} />
      </VaultContext>,
    );
  };
  const text = (html: string) => html.replace(/<[^>]+>/g, "");

  it("is said by name, and not at all if nobody did", () => {
    expect(say({ sealedBy: ["GAma"] })).toBe("");
    expect(text(say({ signedWithBoth: ["GEsi"] }))).toBe(
      "Esi signed with both keys, one quantum-safe",
    );
    expect(text(say({ signedWithBoth: ["GEsi", "GKofi"] }))).toBe(
      "You and Esi signed with both keys, one quantum-safe",
    );
  });

  it("leads to the transaction each of them signed in, if it is still known", () => {
    const history = [
      { kind: "asked", signer: "GEsi", transaction: "01", at: 1 },
      { kind: "sealed", signer: "GAma", transaction: "02", at: 2 },
      { kind: "sealed", signer: "GEsi", transaction: "03", at: 3 },
    ] as const;
    const html = say({ signedWithBoth: ["GEsi", "GKofi"], history: [...history] });
    expect(
      [...html.matchAll(/href="[^"]*\/tx\/(\w+)"[^>]*>(\w+)</g)].map((m) => m.slice(1)),
    ).toEqual([["03", "Esi"]]);
  });
});

describe("the note about a new signer", () => {
  const tell = (name: string, former: QuestionView["former"]) => {
    const signer = vault.signers.find((one) => one.name === name)!;
    const action = { kind: "change", change: "replace-signer", name: "Esi", signer } as const;
    return renderToStaticMarkup(
      <VaultContext value={here}>
        <TellNewcomer question={demoQuestion({ status: "done", action, former })} />
      </VaultContext>,
    );
  };

  it("is for someone who didn't sign before, and not for a signer with a new key", () => {
    const [ama, kofi, esi] = vault.signers;
    expect(tell("Esi", { needed: 2, signers: [ama!, kofi!] })).toContain("Esi can sign now");
    expect(tell("Esi", { needed: 2, signers: [ama!, { ...esi!, key: ama!.key }] })).toBe("");
    expect(tell("Esi", null)).toContain("Esi can sign now");
  });
});

describe("a signer's own request for their key", () => {
  it.each([
    ["Kofi", "Quantum-safe key for Kofi"],
    ["Ama Serwaaa", "Quantum-safe key for Ama Serwaaa"],
    ["Ama Serwaaaa", "Quantum-safe key"],
    ["A".repeat(32), "Quantum-safe key"],
  ])("has a name that the multisig takes, for %s", (name, label) => {
    expect(keyName(name)).toBe(label);
    expect(isName(label)).toBe(true);
    // The answer then starts out as a change, and nobody is told to leave the name out.
    expect(isAboutChange(label)).toBe(true);
    expect(leakIn(label, vault)).toBeNull();
  });
});
