import { memo } from "react";

import { numbersFrom, TURN } from "../rings/shapes.ts";

/**
 * A small ring drawn from a key, so a signer or a payee is recognised before the letters are read.
 * Two keys that look alike as text give faces that don't.
 */
export const Face = memo(function Face({ of, colour }: { of: string; colour?: string }) {
  return (
    <svg
      className="face"
      viewBox="-12 -12 24 24"
      aria-hidden="true"
      style={{ color: colour ?? "var(--soft)" }}
    >
      <path
        fill="currentColor"
        fillOpacity=".22"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
        d={outline(of)}
      />
    </svg>
  );
});

function outline(seed: string): string {
  const next = numbersFrom(seed);
  const petals = 3 + Math.floor(next() * 6);
  const height = 1.5 + next() * 1.5;
  const start = next() * TURN;
  const ripple = 0.4 + next() * 0.8;
  const rippleStart = next() * TURN;
  const points = Array.from({ length: 72 }, (_, i) => {
    const angle = (i / 72) * TURN;
    const radius =
      7.2 +
      height * Math.sin(petals * angle + start) +
      ripple * Math.sin(2 * petals * angle + rippleStart);
    return `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`;
  });
  return `M${points.join("L")}Z`;
}
