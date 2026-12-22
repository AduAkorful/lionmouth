/** Writes units as people read them: 50_000_000_000n with 7 decimals is "5,000". */
export function formatAmount(units: bigint, decimals: number): string {
  if (units < 0n) throw new RangeError("An amount can't be negative.");
  const digits = units.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ",");
  return fraction ? `${grouped}.${fraction}` : grouped;
}

/**
 * Reads an amount someone typed, or returns null if it isn't clearly one amount.
 *
 * Commas are only accepted in groups of three, because "5,00" means five in some countries and
 * could be a slip for 500 in others.
 */
export function parseAmount(text: string, decimals: number): bigint | null {
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) return null;
  const whole = (match[1] ?? "").replaceAll(",", "");
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) return null;
  const units = BigInt(whole + fraction.padEnd(decimals, "0"));
  return units > 0n ? units : null;
}
