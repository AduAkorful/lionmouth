import { Link } from "wouter";

import { count, explorer, short } from "../data/words.ts";
import { CopyButton } from "../ui/copy.tsx";
import { Face } from "../ui/face.tsx";
import { Needed } from "../ui/needed.tsx";
import { usePage } from "../ui/page.ts";
import { Ring, Seats } from "../ui/ring.tsx";
import { vaultParts } from "./question-parts.ts";
import { useVaultHere } from "./vault-context.tsx";

export function SignersScreen() {
  const { vault, people } = useVaultHere();
  const heading = usePage("Signers");
  const opened = vault.questions.filter(({ status }) => status !== "asked");
  return (
    <main>
      <section className={people.length > 5 ? "one-request tall" : "one-request"}>
        <div className="words">
          <h1 ref={heading} tabIndex={-1}>
            {count(people.length)} signers, one vault
          </h1>
          <p>
            This is a {vault.needed}-of-{people.length} multisig: any{" "}
            {count(vault.needed).toLowerCase()} of them have to sign the same answer before the
            vault does anything. No signer sees another's answer until all of them open.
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
              {people.map(({ index, name, wallet, colour, isMe }) => (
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
                    {vault.signers[index]!.key.kind === "ml-dsa-65" && (
                      <span className="small block">Quantum-safe key</span>
                    )}
                  </td>
                  <td className="end small">
                    {opened.length > 0 && (
                      <>
                        Signed{" "}
                        <span className="whole-words">
                          {opened.filter(({ sealedBy }) => sealedBy.includes(wallet!)).length} of{" "}
                          {opened.length}
                        </span>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small soft">
            The signers of a vault can't be changed yet. To change them,{" "}
            <Link href="~/new">create a new vault</Link>. This one goes on by its own rules.
          </p>
          <CopyButton text={`${location.origin}/v/${vault.id}`}>
            Copy a link to this vault
          </CopyButton>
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
