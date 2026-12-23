import type { ReactNode } from "react";

import { useAccount } from "./account-context.tsx";

/**
 * Stands where something needs a wallet and there is none yet. It finishes the sentence "Connect a
 * wallet". That is only a link here, because the button for it is at the top of every screen.
 */
export function NeedWallet({ children }: { children: ReactNode }) {
  const { connect } = useAccount();
  return (
    <p className="note">
      <span>
        <button type="button" className="link" onClick={() => connect()}>
          Connect a wallet
        </button>{" "}
        {children}
      </span>
    </p>
  );
}
