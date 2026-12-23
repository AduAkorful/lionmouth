import { memo } from "react";

import { numbersFrom, TURN } from "../rings/shapes.ts";

export interface MiniPart {
  colour: string;
  /** The same seed gives the same waves, so parts that agree run into each other. Null is empty. */
  seed: string | null;
  at: number;
  half: number;
}

const LINES = [0.92, 0.74, 0.58];
const STEPS = 60;

/** A request's ring at the size of an icon. It is an ordinary drawing, so a list can have many. */
export const MiniRing = memo(function MiniRing({ parts }: { parts: readonly MiniPart[] }) {
  return (
    <svg className="mini" viewBox="-27 -27 54 54" aria-hidden="true" fill="none">
      {parts.map(({ colour, seed, at, half }) =>
        LINES.map((line) => (
          <path
            key={`${at}.${line}`}
            stroke={seed === null ? "var(--soft)" : colour}
            strokeWidth={seed === null ? 0.7 : 1.5}
            strokeOpacity={seed === null ? 0.5 : 0.95}
            strokeLinecap="round"
            d={arc(seed, line, at, half)}
          />
        )),
      )}
    </svg>
  );
});

function arc(seed: string | null, line: number, at: number, half: number): string {
  const next = numbersFrom(seed ?? "");
  const petals = 7 + Math.floor(next() * 7);
  const start = next() * TURN + line * 9;
  const height = seed === null ? 0 : 2.2 + next() * 1.2;
  const reach = half - 0.07;
  const points = Array.from({ length: STEPS + 1 }, (_, i) => {
    const angle = at - reach + (i / STEPS) * reach * 2;
    const radius = 24 * line + height * line * Math.sin(petals * angle + start);
    return `${(radius * Math.cos(angle)).toFixed(1)} ${(radius * Math.sin(angle)).toFixed(1)}`;
  });
  return `M${points.join("L")}`;
}
