import type { CSSProperties } from "react";

/** Follows the name of a signer who has a quantum-safe key, in their colour. */
export function KeyMark({ colour, named = false }: { colour: string; named?: boolean }) {
  return (
    <svg
      className="key-mark"
      viewBox="0 0 16 16"
      style={{ "--c": colour } as CSSProperties}
      {...(named ? { "aria-hidden": true } : { role: "img" })}
    >
      {/* Not where the words stand beside it. */}
      {!named && <title>Quantum-safe key</title>}
      <circle cx="4.6" cy="8" r="3.1" />
      <path d="M7.7 8h7.3M11.2 8v2.7M14.2 8v3.3" />
    </svg>
  );
}
