import { useState } from "react";
import { Link } from "wouter";

import { toHex } from "../data/hex.ts";
import { reasonOf } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Hint } from "../ui/hint.tsx";
import { load } from "../wallet/load.ts";

const SENTENCE = "Invoice 1042: pay Acme 5,000 USDC.";

interface Signed {
  /** The quantum-safe key and its signature. */
  publicKey: Uint8Array;
  bytes: Uint8Array;
  /** Whether a multisig would take both signatures, or the wallet's alone. */
  counts: { both: boolean; one: boolean };
}

/**
 * Does what joining and answering do, with a wallet that is thrown away. The code for that is only
 * fetched once someone wants to.
 */
async function sign(): Promise<Signed> {
  const { hasSigned, hybridKey, KEY_SENTENCE, Keypair, quantumSafeKey, signedByBoth } = await load(
    import("../wallet/library.ts"),
  );
  const wallet = Keypair.random();
  const own = quantumSafeKey(wallet.signMessage(KEY_SENTENCE));
  const known = hybridKey(wallet.publicKey(), own.fingerprint);
  const ordinary = wallet.signMessage(SENTENCE);
  return {
    publicKey: own.publicKey,
    bytes: own.sign(SENTENCE),
    counts: {
      both: hasSigned(known, SENTENCE, signedByBoth(ordinary, own, SENTENCE)),
      one: hasSigned(known, SENTENCE, { tag: "Ed25519", values: [ordinary] }),
    },
  };
}

/** Lets a visitor sign with both keys, and see what happens if only the ordinary signature is there. */
export function QuantumKey() {
  const [signed, setSigned] = useState<Signed | null>(null);
  const [alone, setAlone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setSigned(await sign());
    } catch (error) {
      setProblem(reasonOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="quantum" id="quantum">
      <div>
        <h2>
          <span className="whole-words">Quantum-safe</span> with the wallet you have
        </h2>
        <p>
          Your wallet signs one sentence, and that makes your ML-DSA-65 key. There is nothing to
          install or back up. Every answer then needs both signatures, and the multisig checks them
          on Stellar.
        </p>
      </div>
      <div>
        <blockquote>{SENTENCE}</blockquote>
        {!signed ? (
          <>
            <Button className="btn" busy={busy} onClick={() => void start()}>
              {busy ? "Signing" : "Try it with a throwaway wallet"}
            </Button>
            <Hint busy={busy ? "Making the key in your browser." : null}>{problem}</Hint>
          </>
        ) : (
          <>
            <table className="lines sizes" aria-label="What was made in your browser">
              <tbody>
                <Size name="Quantum-safe key" bytes={signed.publicKey} ordinary={32} />
                <Size name="Its signature" bytes={signed.bytes} ordinary={64} />
              </tbody>
            </table>
            <label className="pick lone">
              <input
                type="checkbox"
                checked={alone}
                onChange={(event) => setAlone(event.target.checked)}
              />
              <span>Leave out the quantum-safe signature</span>
            </label>
            <p className={alone ? "note bad" : "note"} role="status">
              <span>
                {(alone ? signed.counts.one : signed.counts.both)
                  ? "The multisig takes this answer."
                  : "The multisig refuses it. The wallet's signature alone isn't enough, even if it is genuine."}
              </span>
            </p>
            <Link href="/new" className="link">
              Use one in a multisig
            </Link>
          </>
        )}
      </div>
    </section>
  );
}

function Size({ name, bytes, ordinary }: { name: string; bytes: Uint8Array; ordinary: number }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>
        <b>{bytes.length.toLocaleString("en")} bytes</b>
        <span className="soft small block">An ordinary one has {ordinary}</span>
        {/* The start of it is enough to see that it is another one each time. */}
        <span className="mono soft bytes">{toHex(bytes.subarray(0, 120))}</span>
      </td>
    </tr>
  );
}
