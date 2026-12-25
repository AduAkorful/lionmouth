import type { SeatView } from "@lionmouth/shared";

import type { Colour } from "../rings/painter.ts";

/** One colour for each signer a vault can have. The first few are the easiest to tell apart. */
const COLOURS = [
  "#4DF0A8",
  "#8CA6FF",
  "#FF8474",
  "#FFC94D",
  "#5CE1F2",
  "#FF8FD8",
  "#C6F25A",
  "#C79BFF",
  "#FFA564",
  "#7FE3D0",
  "#F5A3B5",
  "#A9C7FF",
  "#E6E07A",
  "#9FF08A",
  "#E0B7FF",
] as const;

/** For a part of the ring that holds nothing yet. */
export const FAINT = "#716D8C";

export const colourOf = (index: number): string => COLOURS[index % COLOURS.length]!;

export function rgb(hex: string): Colour {
  const part = (from: number) => parseInt(hex.slice(from, from + 2), 16) / 255;
  return [part(1), part(3), part(5)];
}

export interface Person {
  index: number;
  name: string;
  /** Null for a seat nobody has taken yet. */
  wallet: string | null;
  colour: string;
  isMe: boolean;
  /** They have a quantum-safe key. On a request that is over: they signed it with one. */
  hasKey: boolean;
}

interface Signing {
  name: string;
  wallet: string | null;
  key?: { quantumSafe: string | null };
}

/** The signers in the vault's own order. Each keeps the same colour on everyone's screen. */
export function peopleOf(signers: readonly Signing[], me: string | null): Person[] {
  return signers.map(({ name, wallet, key }, index) => ({
    index,
    name,
    wallet,
    colour: colourOf(index),
    isMe: wallet !== null && wallet === me,
    hasKey: Boolean(key?.quantumSafe),
  }));
}

/** The same for an invite, where not everyone may have joined yet. */
export const peopleIn = (seats: readonly SeatView[], me: string | null): Person[] =>
  peopleOf(
    seats.map(({ name, wallet, quantumSafe }) => ({ name, wallet, key: { quantumSafe } })),
    me,
  );

/** Whoever is looking sees themselves at the top of the ring, and the others around it in order. */
export function arcOf(index: number, people: readonly Person[]): { at: number; half: number } {
  const top = Math.max(
    0,
    people.findIndex((person) => person.isMe),
  );
  const half = Math.PI / people.length;
  return { at: -Math.PI / 2 + (index - top) * 2 * half, half };
}
