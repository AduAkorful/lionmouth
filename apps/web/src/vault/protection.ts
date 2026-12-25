import type { VaultView } from "@lionmouth/shared";

/**
 * How many signers need a quantum-safe key, so that nobody can make anything happen with forged
 * ordinary signatures alone. The signers who have nothing else must then be too few for a match.
 */
export function protectionOf({ signers, needed }: Pick<VaultView, "signers" | "needed">) {
  const safe = signers.filter(({ key }) => key.quantumSafe !== null).length;
  const enough = signers.length - needed + 1;
  return { safe, enough, isProtected: safe >= enough };
}

/** The same in words. */
export function sayProtection(vault: Pick<VaultView, "signers" | "needed">): string {
  const { safe, enough, isProtected } = protectionOf(vault);
  const have = `${safe} of ${vault.signers.length} signers ${safe === 1 ? "has" : "have"} a quantum-safe key`;
  const result = "forged ordinary signatures alone can't make anything happen.";
  if (isProtected) return `${have}, so ${result}`;
  return `${have}. Once ${enough} ${enough === 1 ? "has" : "have"} one, ${result}`;
}
