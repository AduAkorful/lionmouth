import { VAULT_RELEASES } from "@lionmouth/shared";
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
      `${sentence(list(people.map(({ isMe, name }) => (isMe ? "you" : name))))} each sign an answer alone. One signer can never make the vault do anything.`,
    ],
    [
      `It waits ${wait} if anything is off`,
      `If every signer signs the same answer, the vault acts at once. If enough match but someone differs or doesn't sign, it waits ${wait}, and any one signer can stop it.`,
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
            "Every signer fills in the function and its values alone. During a call, the vault lets go of exactly the money that the answers name, and only to an address on its lists.",
          ] as const,
        ]
      : []),
    ...(quantumSafe > 0
      ? [
          [
            `${count(quantumSafe)} of ${count(people.length).toLowerCase()} keys ${quantumSafe === 1 ? "is" : "are"} quantum-safe`,
            ordinary < vault.needed
              ? "A quantum computer could work out an ordinary key from its address. With all of the ordinary keys here it would still be short of a match, so it couldn't make the vault do anything. It could only stop requests."
              : `A quantum computer could work out an ordinary key from its address. This vault has ${count(ordinary).toLowerCase()} of those, which is enough for a match.`,
          ] as const,
        ]
      : []),
    [
      "The vault can't be changed",
      "Not its signers, its lists or its code. Nobody can, and that includes us. If you need something different, create a new vault. This one goes on by its own rules.",
    ],
  ];
  return (
    <main className="page">
      <h1 ref={heading} tabIndex={-1}>
        The rules of this vault
      </h1>
      <p className="soft wide">The vault enforces these itself, on Stellar.</p>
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
              <th scope="row">Vault contract</th>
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
                      {VAULT_RELEASES.includes(code.data)
                        ? "Read from Stellar just now. Lionmouth released this code, and anyone can build it from the source and get the same hash."
                        : "Lionmouth didn't release this code. Don't use this vault."}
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
                  ? "Your browser read the vault from Stellar itself, and it says the same as this page."
                  : comparison.data
                    ? "The vault says something else. The warning at the top says what."
                    : comparison.error
                      ? "Your browser couldn't reach Stellar to check. It tries again in a minute."
                      : "Your browser is reading the vault from Stellar itself."}
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </main>
  );
}
