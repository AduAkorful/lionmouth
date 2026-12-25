import { Link } from "wouter";

import { count, explorer, short } from "../data/words.ts";
import { CopyButton } from "../ui/copy.tsx";
import { Face } from "../ui/face.tsx";
import { KeyMark } from "../ui/key-mark.tsx";
import { Needed } from "../ui/needed.tsx";
import { usePage } from "../ui/page.ts";
import { Ring, Seats } from "../ui/ring.tsx";
import { Drills } from "./drill-screen.tsx";
import { sayProtection } from "./protection.ts";
import { vaultParts } from "./question-parts.ts";
import { HowToChange } from "./how-to-change.tsx";
import { useWallet } from "../account/use-wallet.ts";
import { QuantumSafeKey } from "../account/quantum-safe-key.tsx";
import { useVaultHere } from "./vault-context.tsx";
import { KEY_PATH, linkToVault } from "./words.ts";

export function SignersScreen() {
  const { vault, people } = useVaultHere();
  const heading = usePage("Signers");
  const opened = vault.questions.filter(({ status }) => status !== "asked");
  return (
    <main>
      <section className={people.length > 5 ? "one-request tall" : "one-request"}>
        <div className="words">
          <h1 ref={heading} tabIndex={-1}>
            {count(people.length)} signers, one multisig
          </h1>
          <p>
            This is a {vault.needed}-of-{people.length} multisig: any{" "}
            {count(vault.needed).toLowerCase()} of them have to sign the same answer before anything
            happens. No signer sees another's answer until all of them open.
          </p>
          <table className="lines members">
            <thead className="hidden">
              <tr>
                <th>Signer</th>
                <th>Wallet</th>
                <th>Requests signed</th>
              </tr>
            </thead>
            <tbody>
              {people.map(({ index, name, wallet, colour, isMe, hasKey }) => {
                // Nobody missed a request from before they signed here.
                const theirs = opened.filter(
                  ({ former }) => !former || former.signers.some((one) => one.wallet === wallet),
                );
                return (
                  <tr key={index}>
                    <th scope="row">
                      <span className="who">
                        <Face of={wallet!} colour={colour} />
                        {name}
                        {isMe && <span className="soft">you</span>}
                      </span>
                    </th>
                    <td className="soft">
                      <a
                        className="mono"
                        href={explorer.account(wallet!)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {short(wallet!)}
                      </a>
                      {hasKey && (
                        <span className="small block whole-words">
                          <KeyMark colour={colour} named /> Quantum-safe key
                        </span>
                      )}
                    </td>
                    <td className="end small">
                      {theirs.length > 0 && (
                        <>
                          Signed{" "}
                          <span className="whole-words">
                            {theirs.filter(({ sealedBy }) => sealedBy.includes(wallet!)).length} of{" "}
                            {theirs.length}
                          </span>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p>{sayProtection(vault)}</p>
          <OwnKey />
          <Drills />
          <HowToChange to="To add, replace or remove a signer" />
          <CopyButton text={linkToVault(vault.id)}>Copy a link to this multisig</CopyButton>
        </div>
        <div className={people.length > 5 ? "scene sticky" : "scene"}>
          <Ring
            parts={vaultParts(vault.id, people, true)}
            count={people.length}
            seats={<Seats people={people} standing={() => "plain"} />}
          >
            <Needed needed={vault.needed} of={people.length} />
          </Ring>
        </div>
      </section>
    </main>
  );
}

/** How a signer who has no quantum-safe key gets one, and keeps their wallet. */
function OwnKey() {
  const { me } = useVaultHere();
  const wallet = useWallet();
  if (!me || !wallet || me.hasKey) return null;
  return (
    <div className="how">
      <p className="soft wide">
        Your wallet can make yours. The other signers have to add it, and need its code from you.
      </p>
      <div className="row">
        <QuantumSafeKey
          wallet={wallet}
          className="btn line slim"
          then={
            <Link href={KEY_PATH} className="btn slim">
              Ask them to add it
            </Link>
          }
        >
          Show my quantum-safe key
        </QuantumSafeKey>
      </div>
    </div>
  );
}
