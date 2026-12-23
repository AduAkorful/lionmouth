import { keyAddress, type QuestionView } from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";

import type { Person } from "../data/people.ts";
import { reader } from "../data/reads.ts";
import { reasonOf } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Face } from "../ui/face.tsx";
import { Hint } from "../ui/hint.tsx";

/** How much of a locked answer to show. All of it looks the same. */
const ENOUGH = 96;

interface Seen {
  locked: { person: Person; text: string }[];
  /** Where the key will be. */
  address: string;
  /** What drand says when it is asked for the key now. */
  reply: string;
  isOut: boolean;
}

/** Tries to read the answers before their time, from this browser and without our server. */
async function look(vault: string, question: QuestionView, people: readonly Person[]) {
  const signed = people.filter(({ wallet }) => question.sealedBy.includes(wallet!));
  const client = await reader(vault);
  const address = await keyAddress(question.opensAt);
  const [reply, ...seals] = await Promise.all([
    fetch(address, { cache: "no-store" }),
    ...signed.map(({ wallet }) => client.sealed({ question: question.id, signer: wallet! })),
  ]);
  const said = (await reply.text()).replace(/^\{"error":"(.*)"\}$/, "$1").trim();
  const seen: Seen = {
    address,
    isOut: reply.ok,
    reply: `${reply.status} ${said}`.slice(0, ENOUGH),
    locked: signed.flatMap((person, i) => {
      const seal = seals[i]!.result;
      return seal ? [{ person, text: contentsOf(seal.locked) }] : [];
    }),
  };
  return seen;
}

/** The part of a locked answer that isn't the same in all of them. */
const contentsOf = (locked: Uint8Array): string =>
  new TextDecoder()
    .decode(locked)
    .replace(/-----[^-]+-----|\s/g, "")
    .slice(-ENOUGH);

export function Peek({
  vault,
  question,
  people,
}: {
  vault: string;
  question: QuestionView;
  people: readonly Person[];
}) {
  const looking = useMutation({ mutationFn: () => look(vault, question, people) });
  const { data } = looking;
  return (
    <div className="peek">
      {data && (
        <>
          {data.locked.map(({ person, text }) => (
            <p key={person.index}>
              <span className="who">
                <Face of={person.wallet!} colour={person.colour} />
                {person.name}
              </span>
              <span className="mono soft whole">{text}…</span>
            </p>
          ))}
          <p role="status">
            {data.isOut ? (
              "The key is out by now, so these are about to be opened for everyone."
            ) : (
              <>
                That is all anyone can read. The key comes from{" "}
                <a href={data.address} target="_blank" rel="noreferrer">
                  drand, a public network
                </a>
                , and to your browser it just said: “{data.reply}”.
              </>
            )}
          </p>
        </>
      )}
      <Button className="btn line slim" busy={looking.isPending} onClick={() => looking.mutate()}>
        {data ? "Try again" : "Try to read their answers"}
      </Button>
      <Hint busy={looking.isPending ? "Reading them from Stellar" : null}>
        {looking.error && reasonOf(looking.error)}
      </Hint>
    </div>
  );
}
