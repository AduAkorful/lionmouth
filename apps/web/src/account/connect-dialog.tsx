import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { reasonOf } from "../data/words.ts";
import { Dialog } from "../ui/dialog.tsx";
import { connect, listWallets, makeTestWallet, testWallets } from "../wallet/index.ts";
import type { Connecting } from "./account-context.tsx";
import { TestWallets } from "./test-wallets.tsx";
import { Button } from "../ui/button.tsx";
import { Hint, useHint } from "../ui/hint.tsx";

/** A phone's browser has no extensions, so there is no use in offering one that isn't there. */
const onPhone = () => matchMedia("(pointer: coarse)").matches;

export function ConnectDialog({ why, onClose }: { why: Connecting; onClose: () => void }) {
  const wallets = useQuery({ queryKey: ["wallets"], queryFn: listWallets, staleTime: 0 });
  const offered = wallets.data?.filter(({ installed }) => installed || !onPhone());
  /** What we are waiting for, in words. */
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useHint();
  const [name, setName] = useState(why.name ?? "");
  const [quantumSafe, setQuantumSafe] = useState(false);
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  const done = () => {
    // Whoever closed the window meanwhile doesn't want to be asked for a signature any more.
    if (!open.current) return;
    onClose();
    why.then?.();
  };

  const attempt = async (words: string, action: () => Promise<unknown>) => {
    setBusy(words);
    setProblem(null);
    try {
      await action();
      done();
    } catch (error) {
      setProblem(reasonOf(error));
    } finally {
      setBusy(null);
    }
  };
  const makeTest = (event: FormEvent) => {
    event.preventDefault();
    void attempt("Making your test wallet and asking for test money.", () =>
      makeTestWallet(name.trim() || `Test wallet ${testWallets().length + 1}`, quantumSafe),
    );
  };

  return (
    <Dialog title="Connect a wallet" onClose={onClose}>
      <p>
        Your wallet holds your key and signs for you, so Lionmouth never sees it. For each answer,
        it shows you one plain sentence to sign.
      </p>
      <div className="whole-width">
        {wallets.isPending && <p className="soft">Looking for wallets in this browser.</p>}
        {wallets.error && <Hint>{reasonOf(wallets.error)}</Hint>}
        {offered?.map(({ id, label, icon, installed, installUrl }) =>
          installed ? (
            <Button
              key={id}
              className="pick"
              busy={busy !== null}
              onClick={() =>
                void attempt(`Look for ${label}'s window, and allow the connection.`, () =>
                  connect(id),
                )
              }
            >
              {icon && <img src={icon} alt="" width="26" height="26" />}
              <b>{label}</b>
              <span className="soft small">Connect</span>
            </Button>
          ) : (
            <a key={id} className="pick away" href={installUrl} target="_blank" rel="noreferrer">
              {icon && <img src={icon} alt="" width="26" height="26" />}
              <b>{label}</b>
              <span className="soft small">Get it</span>
            </a>
          ),
        )}
      </div>
      <form className="field" onSubmit={makeTest}>
        <label htmlFor="test-name">Or give a test wallet a name</label>
        <p className="small soft" id="test-name-is">
          It lives in this browser and holds test money only, so you can try everything without
          installing anything.
        </p>
        <div className="row tight">
          <input
            id="test-name"
            className="box"
            placeholder="Like Ama"
            aria-describedby="test-name-is"
            maxLength={32}
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" className="btn slim" busy={busy !== null}>
            Make it
          </Button>
        </div>
        <label className="pick plain">
          <input
            type="checkbox"
            checked={quantumSafe}
            onChange={(event) => setQuantumSafe(event.target.checked)}
          />
          <span>
            <b>Give it a quantum-safe key as well</b>
            <span className="soft small">
              It signs answers with it. Stellar can check such a key, but no other wallet has one
              yet.
            </span>
          </span>
        </label>
      </form>
      <TestWallets title="Your test wallets" onSwitch={done} />
      <Hint busy={busy}>{problem}</Hint>
      <button type="button" className="link" onClick={onClose}>
        Not now
      </button>
    </Dialog>
  );
}
