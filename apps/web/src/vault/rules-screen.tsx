import { VAULT_CODE } from "@lionmouth/shared";
import { useQuery } from "@tanstack/react-query";

import { useComparison } from "../data/checks.ts";
import { readCode } from "../data/stellar.ts";
import { lengthInWords } from "../data/time.ts";
import { count, explorer, list, sentence } from "../data/words.ts";
import { CopyButton } from "../ui/copy.tsx";
import { usePage } from "../ui/page.ts";
import { useVaultHere } from "./vault-context.tsx";

export function RulesScreen() {
  const { vault, people } = useVaultHere();
  const comparison = useComparison(vault.id);
  const code = useQuery({
    queryKey: ["code", vault.id],
    queryFn: () => readCode(vault.id),
    staleTime: Infinity,
  });
  const heading = usePage("Rules");
  const quantumSafe = vault.signers.filter(({ key }) => key.kind === "ml-dsa-65").length;
  const ordinary = people.length - quantumSafe;
  const wait = lengthInWords(vault.wait);
  const needed = count(vault.needed);
  const { payees, contracts } = vault;
  const canPay = payees.length > 0;
  const canCall = contracts.length > 0;
  const rules = [
    [
      `${needed} of ${count(people.length).toLowerCase()} signatures must match`,
      `${sentence(list(people.map(({ isMe, name }) => (isMe ? "you" : name))))} each sign an answer alone. One alone can never make anything happen.`,
    ],
    [
      `It waits ${wait} if anything is off`,
      `If every signer signs the same answer, it acts at once. If enough match but someone differs or doesn't sign, it waits ${wait}, and any one signer can stop it.`,
    ],
    ...(canPay
      ? [
          [
            "Payments only go to its payees",
            "A payment has no box to paste an address into, so a changed address has nowhere to go.",
          ] as const,
        ]
      : []),
    ...(canCall
      ? [
          [
            `It only calls ${list(contracts.map(({ name }) => name))}`,
            "Every signer fills in the function and its values alone. A call can only take the money that the answers name, and only to an address on the lists.",
          ] as const,
        ]
      : []),
    ...(quantumSafe > 0
      ? [
          [
            `${count(quantumSafe)} of ${count(people.length).toLowerCase()} keys ${quantumSafe === 1 ? "is" : "are"} quantum-safe`,
            ordinary < vault.needed
              ? "The ordinary keys are too few for a match. Whoever broke all of them could only stop requests."
              : `The other ${count(ordinary).toLowerCase()} are ordinary keys, which is enough for a match.`,
          ] as const,
        ]
      : []),
    [
      `A change to the multisig always waits ${wait}`,
      "Its signers can change who it pays, what it calls and who signs. Each of them writes the change alone, and even if all of them agree, any one signer can still stop it. A name never comes to stand for another address.",
    ],
    [
      "A stolen key can be replaced",
      "Whoever stops a change that takes a signer's place away can't stop another one asked for in the 30 days after. So nobody can hold on to a place with a stolen key.",
    ],
    [
      "Its code can't be changed",
      "Neither can its name, its assets or how long it waits. Nobody can change those, and that includes us.",
    ],
  ];
  return (
    <main className="page">
      <h1 ref={heading} tabIndex={-1}>
        The rules of this multisig
      </h1>
      <p className="soft wide">The contract enforces these itself.</p>
      <div className="rules">
        {rules.map(([title, says]) => (
          <div key={title}>
            <h2 className="num">{sentence(title)}</h2>
            <p className="soft">{says}</p>
          </div>
        ))}
      </div>
      <section className="ledger">
        <h2>Check it yourself</h2>
        <table className="lines facts">
          <tbody>
            <tr>
              <th scope="row">Its contract</th>
              <td>
                <span className="mono whole">{vault.id}</span>
                <span className="row">
                  <CopyButton text={vault.id} />
                  <a
                    className="link"
                    href={explorer.contract(vault.id)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    See it on Stellar
                  </a>
                </span>
              </td>
            </tr>
            <tr>
              <th scope="row">Its code</th>
              <td>
                {code.data ? (
                  <>
                    <span className="mono whole">{code.data}</span>
                    <span className="small soft">
                      {code.data === VAULT_CODE
                        ? "This is Lionmouth's code. Build it from the source and you get the same hash."
                        : "This isn't Lionmouth's code. Don't use this multisig."}
                    </span>
                  </>
                ) : (
                  <span className="soft">
                    {code.error
                      ? "Your browser couldn't read it from Stellar. Reload the page to try again."
                      : "Reading it from Stellar"}
                  </span>
                )}
              </td>
            </tr>
            <tr>
              <th scope="row">This page</th>
              <td role="status">
                {comparison.data === null
                  ? "Checked against the contract. It says the same."
                  : comparison.data
                    ? "The contract says something else. The warning at the top says what."
                    : comparison.error
                      ? "Couldn't reach Stellar to check. It tries again in a minute."
                      : "Checking it against the contract."}
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </main>
  );
}
