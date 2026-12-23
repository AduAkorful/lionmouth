import { peopleOf } from "../data/people.ts";

/** Three made-up signers. Whoever is reading takes Kofi's seat when they try it. */
const SIGNERS = [
  { name: "Ama", wallet: "ama" },
  { name: "Kofi", wallet: "kofi" },
  { name: "Esi", wallet: "esi" },
];
export const TEAM = peopleOf(SIGNERS, "kofi").map((person) => ({ ...person, isMe: false }));
export const WITH_YOU = peopleOf(SIGNERS, "kofi");
/** The seats of a vault that is still to be made. */
export const NOBODY = peopleOf(
  ["You", "Signer 2", "Signer 3"].map((name) => ({ name, wallet: null })),
  null,
);
