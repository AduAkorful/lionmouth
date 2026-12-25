import { Link } from "wouter";

import { usePage } from "../ui/page.ts";
import { Ring } from "../ui/ring.tsx";
import { partsOf } from "../vault/question-parts.ts";
import { decide, usdc } from "./demo-question.ts";
import { FrontBar } from "./front-bar.tsx";
import { TEAM } from "./people.ts";

const STEPS = [
  [
    "Set it up together",
    "One of you names the signers, how many must match, how long a decision waits, and who it may pay. Everyone opens the same link, reads the same terms, and joins by signing them.",
  ],
  [
    "Ask",
    "Any signer names what needs doing, such as Invoice 1042, and picks when the answers open. If you turn on reminders, you hear about it.",
  ],
  [
    "Answer from your own copy",
    "Pick the payee and type the amount, or pick a contract's function and fill in its values. Check the sentence in your wallet and sign it. After that you can't change your answer.",
  ],
  ["Wait for the opening", "Nobody can read an answer before then. You only see who has signed."],
] as const;

const answers = (...amounts: string[]) =>
  decide(
    amounts.map((amount, index) => ({
      signer: TEAM[index]!.wallet!,
      action: usdc("Acme", amount),
    })),
  );
const OUTCOMES = [
  {
    title: "All of you wrote the same",
    says: "It happens at once.",
    question: { ...answers("5000", "5000", "5000"), id: 11 },
  },
  {
    title: "Enough of you did",
    says: "It waits for the time you agreed on. Until that is over, any one of you can stop it.",
    question: { ...answers("5000", "5000", "50000"), id: 12 },
  },
  {
    title: "Too few of you did",
    says: "Nothing happens. You all see who wrote what, and can ask again.",
    question: { ...answers("5000", "500", "50000"), id: 13 },
  },
];

const TROUBLE = [
  [
    "A signer loses their wallet",
    "The others are still enough. They give that place to a new wallet.",
  ],
  [
    "A signer's wallet is stolen",
    "Alone it can't move anything. It can hold payments up, and stop its own replacement once. After that it can't for 30 days.",
  ],
  [
    "A supplier has a new account",
    "Each of you asks them for it yourself. It gets a new name on the list, so an old name never leads to another address.",
  ],
  [
    "Lionmouth goes down",
    "The multisig lives on Stellar and doesn't need us. Anyone can open its requests and carry out its decisions with Stellar's own tools.",
  ],
  [
    "Lionmouth is hacked",
    "Our server could delay things or show you something false. It can't read an answer early, change one, or pay anyone.",
  ],
  [
    "You want to practise",
    "Ask for a fire drill. Some of you may get a false bill, and afterwards you see who noticed. No money moves.",
  ],
] as const;

/** What the front page leaves out: how a team starts, what its answers lead to, and what if. */
export function HowItWorks() {
  const heading = usePage("How it works");
  return (
    <div className="landing how">
      <FrontBar />
      <main>
        <div className="top">
          <h1 ref={heading} tabIndex={-1}>
            How it works
          </h1>
        </div>

        <section className="steps">
          <h2>From the invite to an answer</h2>
          <ol>
            {STEPS.map(([title, says]) => (
              <li key={title}>
                <h3>{title}</h3>
                <p className="soft">{says}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="steps outcomes">
          <h2>When the answers open</h2>
          <ul>
            {OUTCOMES.map(({ title, says, question }) => (
              <li key={title}>
                <Ring
                  parts={partsOf("how", question, TEAM, { joined: question.status === "done" })}
                />
                <h3>{title}</h3>
                <p className="soft">{says}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="problem">
          <h2>When something has to change</h2>
          <div>
            <p>
              You can add and remove signers, payees and contracts in the same way: each of you
              writes the change alone. It always waits, even if all of you wrote the same.
            </p>
            <p>
              When the signers change, every open request is called off. The new team asks again.
            </p>
            <p>Nobody can change the multisig's code, and that includes us.</p>
          </div>
        </section>

        <section className="know">
          <h2>What if</h2>
          <dl>
            {TROUBLE.map(([title, says]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd className="soft">{says}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="row">
          <Link href="/new" className="btn">
            Create a multisig
          </Link>
          <Link href="/thief" className="link">
            Try to rob one
          </Link>
        </div>
      </main>
    </div>
  );
}
