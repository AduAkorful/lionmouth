import { useState } from "react";

import { short } from "../data/words.ts";
import { Face } from "../ui/face.tsx";
import { useAccount } from "./account-context.tsx";
import { AccountDialog } from "./account-dialog.tsx";
import { useWallet } from "./use-wallet.ts";

/** Who you are, at the top of every screen. */
export function AccountButton({ colour }: { colour?: string | undefined }) {
  const wallet = useWallet();
  const { connect } = useAccount();
  const [open, setOpen] = useState(false);
  if (!wallet) {
    return (
      <button type="button" className="btn slim connect" onClick={() => connect()}>
        Connect a wallet
      </button>
    );
  }
  return (
    <>
      <button type="button" className="me" onClick={() => setOpen(true)}>
        <Face of={wallet.address} {...(colour && { colour })} />
        <span>{wallet.name ?? wallet.label}</span>
        <span className="mono soft">{short(wallet.address)}</span>
      </button>
      {open && <AccountDialog wallet={wallet} onClose={() => setOpen(false)} />}
    </>
  );
}
