import { useState } from "react";

import { short } from "../data/words.ts";
import { Face } from "../ui/face.tsx";
import { removeTestWallet, testWallets, useTestWallet as switchTo } from "../wallet/index.ts";
import { useWallet } from "./use-wallet.ts";

/** The test wallets made in this browser, to switch between or to remove. */
export function TestWallets({ title, onSwitch }: { title: string; onSwitch: () => void }) {
  const wallet = useWallet();
  const [removing, setRemoving] = useState<string | null>(null);
  const others = testWallets().filter(({ address }) => address !== wallet?.address);
  if (others.length === 0) return null;
  return (
    <fieldset>
      <legend>{title}</legend>
      {others.map(({ name, address }) => (
        <div className="pick" key={address}>
          {removing === address ? (
            <>
              <span className="small">
                Remove {name}? Its key is only in this browser, so it is gone for good.
              </span>
              <span className="row tight">
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    removeTestWallet(address);
                    setRemoving(null);
                  }}
                >
                  Remove
                </button>
                <button type="button" className="link" onClick={() => setRemoving(null)}>
                  Keep
                </button>
              </span>
            </>
          ) : (
            <>
              <button
                type="button"
                className="key switch"
                onClick={() => {
                  switchTo(address);
                  onSwitch();
                }}
              >
                <Face of={address} />
                <b>{name}</b>
                <span className="mono soft">{short(address)}</span>
              </button>
              <button
                type="button"
                className="link small soft"
                onClick={() => setRemoving(address)}
                aria-label={`Remove ${name}`}
              >
                Remove
              </button>
            </>
          )}
        </div>
      ))}
    </fieldset>
  );
}
