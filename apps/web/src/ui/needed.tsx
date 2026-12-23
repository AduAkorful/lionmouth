import { sized } from "./money.tsx";

/** A vault's rule, in its ring's mouth. */
export function Needed({ needed, of }: { needed: number; of: number }) {
  return (
    <>
      <span className="num" style={sized(6)}>
        {needed} of {of}
      </span>
      <span className="cap">signatures needed</span>
    </>
  );
}
