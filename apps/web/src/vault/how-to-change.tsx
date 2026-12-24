import { Link } from "wouter";

import { lengthInWords } from "../data/time.ts";
import { useVaultHere } from "./vault-context.tsx";

/** How this part of a vault can be changed, and where a signer starts that. */
export function HowToChange({ to }: { to: string }) {
  const { vault, me } = useVaultHere();
  return (
    <div className="how">
      <p className="soft wide">
        {to}, enough signers have to write the same change, each on their own. It always waits{" "}
        {lengthInWords(vault.wait)}, and any one signer can stop it.
      </p>
      {me && (
        <Link href="/ask?about=change" className="btn line slim">
          Ask for a change
        </Link>
      )}
    </div>
  );
}
