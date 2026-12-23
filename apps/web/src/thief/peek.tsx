import type { QuestionView } from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";

import type { Person } from "../data/people.ts";
import { reasonOf } from "../data/words.ts";
import { Button } from "../ui/button.tsx";
import { Face } from "../ui/face.tsx";
import { Hint } from "../ui/hint.tsx";
import { load } from "../wallet/load.ts";

export function Peek({
  vault,
  question,
  people,
}: {
  vault: string;
  question: QuestionView;
  people: readonly Person[];
}) {
  const looking = useMutation({
    mutationFn: async () => (await load(import("./look.ts"))).look(vault, question, people),
  });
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
