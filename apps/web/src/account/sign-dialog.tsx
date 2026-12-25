import type { Wallet } from "../wallet/index.ts";

import { Dialog } from "../ui/dialog.tsx";

export interface SigningRequest {
  wallet: Wallet;
  words: string;
  /** True if the wallet shows exactly these words, false if it describes a transaction itself. */
  exact: boolean;
  advice: string | undefined;
  /** Whether the signer's quantum-safe key signs them too. */
  both: boolean;
  /** Null while an extension or a phone is asking in its own window. */
  onSign: (() => void) | null;
  onCancel: () => void;
}

export function SignDialog({ request }: { request: SigningRequest }) {
  const { wallet, words, exact, advice, both, onSign, onCancel } = request;
  // An answer's last sentence is made of codes. They matter, but nobody can read them.
  const last = words.lastIndexOf(". ") + 1;
  const end = exact && /[0-9A-Za-z]{32}/.test(words.slice(last)) ? last : words.length;
  const codes = words.slice(end).trim();
  return (
    <Dialog
      title={onSign ? "Your test wallet is asking you to sign" : `Look at ${wallet.label}`}
      onClose={onCancel}
    >
      {!onSign && (
        <p>
          {exact
            ? "It should show exactly these words:"
            : "It is asking you to sign a transaction that does this:"}
        </p>
      )}
      <blockquote>
        {words.slice(0, end)}
        {codes && <span className="mono soft codes"> {codes}</span>}
      </blockquote>
      {both && <span className="badge">Your quantum-safe key signs it too</span>}
      <p className="small soft">{advice ?? "Lionmouth can't change it after you sign."}</p>
      <div className="row">
        {wallet.app && (
          <a className="btn" href={wallet.app}>
            Open {wallet.label}
          </a>
        )}
        {onSign && (
          <button type="button" className="btn" onClick={onSign}>
            Sign
          </button>
        )}
        <button type="button" className="link" onClick={onCancel}>
          Go back
        </button>
      </div>
    </Dialog>
  );
}
