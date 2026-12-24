import type { Wallet } from "../wallet/index.ts";

import { Dialog } from "../ui/dialog.tsx";

export interface SigningRequest {
  wallet: Wallet;
  words: string;
  /** True if the wallet shows exactly these words, false if it describes a transaction itself. */
  exact: boolean;
  advice: string | undefined;
  /** Whether a quantum-safe key signs them. */
  quantumSafe: boolean;
  /** Null while an extension or a phone is asking in its own window. */
  onSign: (() => void) | null;
  onCancel: () => void;
}

export function SignDialog({ request }: { request: SigningRequest }) {
  const { wallet, words, exact, advice, quantumSafe, onSign, onCancel } = request;
  // The last sentence of a text to sign is made of codes. They matter, but nobody can read them.
  const end = exact ? words.lastIndexOf(". ") + 1 : words.length;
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
      {quantumSafe && <span className="badge">Quantum-safe signature</span>}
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
