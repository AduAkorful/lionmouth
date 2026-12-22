import { formatAmount } from "@lionmouth/shared";

export const say = (text: string) => console.log(text);
export const step = (title: string) => say(`\n${title}`);
export const xlm = (units: bigint) => `${formatAmount(units, 7)} XLM`;

export function expect(condition: boolean, what: string): void {
  if (!condition) throw new Error(`This should be true: ${what}`);
  say(`  ✓ ${what}`);
}
