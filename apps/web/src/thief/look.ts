import { keyAddress, type QuestionView } from "@lionmouth/shared";

import type { Person } from "../data/people.ts";
import { reader } from "../data/reads.ts";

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
export async function look(vault: string, question: QuestionView, people: readonly Person[]) {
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
