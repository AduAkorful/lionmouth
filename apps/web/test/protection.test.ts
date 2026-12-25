import { describe, expect, it } from "vitest";

import { protectionOf, sayProtection } from "../src/vault/protection.ts";

/** A vault with this many signers, of whom the first `safe` have a quantum-safe key. */
const vault = (needed: number, total: number, safe: number) => ({
  needed,
  signers: Array.from({ length: total }, (_, index) => ({
    name: `Signer ${index}`,
    wallet: "G",
    key: { ordinary: `${index}`, quantumSafe: index < safe ? "ab" : null },
  })),
});

describe("forged ordinary signatures", () => {
  // Whoever can forge the ordinary ones has all the signers without a second key on their side.
  it("are too few exactly when the signers without another key can't reach a match", () => {
    for (let total = 2; total <= 20; total++) {
      for (let needed = 2; needed <= total; needed++) {
        for (let safe = 0; safe <= total; safe++) {
          const { isProtected, enough } = protectionOf(vault(needed, total, safe));
          expect(isProtected).toBe(total - safe < needed);
          expect(isProtected).toBe(safe >= enough);
        }
      }
    }
  });

  it.each([
    [2, 3, 0, "0 of 3 signers have a quantum-safe key. Once 2 have one, forged"],
    [2, 3, 1, "1 of 3 signers has a quantum-safe key. Once 2 have one, forged"],
    [2, 3, 2, "2 of 3 signers have a quantum-safe key, so forged"],
    [2, 3, 3, "3 of 3 signers have a quantum-safe key, so forged"],
    [3, 3, 0, "0 of 3 signers have a quantum-safe key. Once 1 has one, forged"],
    [3, 3, 1, "1 of 3 signers has a quantum-safe key, so forged"],
  ])("are put into words for %i of %i with %i keys", (needed, total, safe, words) => {
    expect(sayProtection(vault(needed, total, safe))).toBe(
      `${words} ordinary signatures alone can't make anything happen.`,
    );
  });
});
