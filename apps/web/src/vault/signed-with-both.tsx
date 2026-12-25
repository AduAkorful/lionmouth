import type { QuestionView } from "@lionmouth/shared";

import { explorer } from "../data/words.ts";
import { KeyMark } from "../ui/key-mark.tsx";
import { Listed } from "../ui/listed.tsx";
import { Unbroken } from "../ui/unbroken.tsx";
import { useVaultHere } from "./vault-context.tsx";

/** Whoever signed with a quantum-safe key too. Each name leads to the transaction with the signatures. */
export function SignedWithBoth({ question }: { question: QuestionView }) {
  const { people } = useVaultHere();
  const both = people.filter(({ wallet }) => question.signedWithBoth.includes(wallet!));
  if (both.length === 0) return null;
  return (
    <p className="with-both">
      <KeyMark colour="var(--soft)" named />
      <span>
        <Listed
          of={both.map(({ name, isMe, wallet }) => {
            const said = isMe ? "You" : name;
            const sealed = question.history.find(
              ({ kind, signer }) => kind === "sealed" && signer === wallet,
            );
            return sealed ? (
              <a
                className="link"
                href={explorer.transaction(sealed.transaction)}
                target="_blank"
                rel="noreferrer"
              >
                {said}
              </a>
            ) : (
              said
            );
          })}
        />{" "}
        <Unbroken>signed with both keys, one quantum-safe</Unbroken>
      </span>
    </p>
  );
}
