import { useState } from "react";
import { Link } from "wouter";

import { toHex } from "../data/hex.ts";
import { reasonOf } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Hint } from "../ui/hint.tsx";
import { load } from "../wallet/load.ts";

const [REAL, CHANGED] = ["5,000", "50,000"];
const [BEFORE, AFTER] = ["Invoice 1042: pay Acme ", " USDC."];
const sentence = (amount: string) => BEFORE + amount + AFTER;

interface Signed {
  publicKey: Uint8Array;
  bytes: Uint8Array;
  /** Whether the signature is one of these words. */
  fits: (words: string) => boolean;
}

/** Makes a real key and signs with it. The code for that is only fetched once someone wants to. */
async function sign(words: string): Promise<Signed> {
  const { quantumSafePair, hasSigned } = await load(import("../wallet/library.ts"));
  const { key, sign } = quantumSafePair(crypto.getRandomValues(new Uint8Array(32)));
  const signature = sign(words);
  const [publicKey, bytes] = signature.values as [Uint8Array, Uint8Array];
  return { publicKey, bytes, fits: (words) => hasSigned(key, words, signature) };
}

/** Lets a visitor sign with a quantum-safe key, and see what happens if the words change after that. */
export function QuantumKey() {
  const [signed, setSigned] = useState<Signed | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const amount = changed ? CHANGED : REAL;

  const start = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setSigned(await sign(sentence(REAL)));
    } catch (error) {
      setProblem(reasonOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="quantum" id="quantum">
      <div>
        <h2>Sign with a quantum-safe key</h2>
        <p>
          Answer with ML-DSA-65, and the multisig checks it on Stellar. Only our test wallets have
          such keys so far.
        </p>
      </div>
      <div>
        <blockquote>
          {BEFORE}
          {changed ? <mark>{amount}</mark> : amount}
          {AFTER}
        </blockquote>
        {!signed ? (
          <>
            <Button className="btn" busy={busy} onClick={() => void start()}>
              {busy ? "Signing" : "Make a key and sign this"}
            </Button>
            <Hint busy={busy ? "Making the key in your browser." : null}>{problem}</Hint>
          </>
        ) : (
          <>
            <table className="lines sizes" aria-label="What was made in your browser">
              <tbody>
                <Size name="Your key" bytes={signed.publicKey} ordinary={32} />
                <Size name="Your signature" bytes={signed.bytes} ordinary={64} />
              </tbody>
            </table>
            <label className="pick lone">
              <input
                type="checkbox"
                checked={changed}
                onChange={(event) => setChanged(event.target.checked)}
              />
              <span>
                Change {REAL} to {CHANGED} after signing
              </span>
            </label>
            <p className={changed ? "note bad" : "note"} role="status">
              <span>
                {signed.fits(sentence(amount))
                  ? "The signature fits these words."
                  : "The signature doesn't fit any more, so the multisig would refuse it."}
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
