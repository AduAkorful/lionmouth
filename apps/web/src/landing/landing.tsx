import { useEffect, useState } from "react";
import { Link } from "wouter";

import { Needed } from "../ui/needed.tsx";
import { usePage } from "../ui/page.ts";
import { Ring, Seats } from "../ui/ring.tsx";
import { partsOf, vaultParts } from "../vault/question-parts.ts";
import { decide, demoQuestion, usdc } from "./demo-question.ts";
import { FrontBar } from "./front-bar.tsx";
import { NOBODY, TEAM } from "./people.ts";
import { TryIt } from "./try-it.tsx";

const SOURCE = "https://github.com/AduAkorful/lionmouth";
const FBI = "https://www.ic3.gov/PSA/2025/PSA250226";

export function Landing() {
  const heading = usePage("");
  return (
    <div className="landing">
      <FrontBar />
      <main>
        <section className="hello">
          <div className="words">
            <h1 ref={heading} tabIndex={-1}>
              The multisig with no approve button
            </h1>
            <p>
              A shared wallet on Stellar for your team's money and contracts. Each signer writes the
              payment or the contract call themselves, without seeing the others. It only happens
              when enough of them wrote the same thing.
            </p>
            <div className="row">
              <Link href="/new" className="btn">
                Create a vault
              </Link>
              <a href="#try" className="link">
                Try it without a wallet
              </a>
              <span className="badge quiet">Test money only</span>
            </div>
          </div>
          <HeroRing />
        </section>

        <section className="problem">
          <h2>Everyone approved it. Nobody checked it.</h2>
          <div>
            <p>
              In most multisigs one person prepares a transaction, and everyone else gets a button.
              If that one person was fooled, or their screen was lying, each signer after them
              approves the same mistake.
            </p>
            <p>
              That is how Bybit lost{" "}
              <a href={FBI} target="_blank" rel="noreferrer">
                about 1.5 billion dollars
              </a>{" "}
              in February 2025. It took several signatures to move that money, and all of them were
              given, to a transfer that looked normal on the signers' screens.
            </p>
            <p>
              Lionmouth gives the signers nothing to approve. Each of them has to know the answer.
            </p>
            <Link href="/thief" className="btn line">
              Try to rob a vault
            </Link>
          </div>
        </section>

        <TryIt />
        <Steps />

        <section className="problem calls">
          <h2>It can run your contracts too</h2>
          <div>
            <p>
              Many teams use a multisig as the admin of a contract. One person sends the others a
              transaction full of calldata, and they sign something they can't read.
            </p>
            <p>
              In Lionmouth nobody sends calldata. Each signer picks the function and types its
              values, such as set_fee with 200, and their wallet shows a sentence that says exactly
              that. It works with any function of the contracts your vault was set up for.
            </p>
            <p>If you don't know what should change, there is nothing for you to sign.</p>
          </div>
        </section>

        <section className="compare">
          <h2>What changes for the people who sign</h2>
          <table className="lines">
            <thead>
              <tr>
                <td />
                <th scope="col">A usual multisig</th>
                <th scope="col">Lionmouth</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON.map(([what, usual, here]) => (
                <tr key={what}>
                  <th scope="row">{what}</th>
                  <td data-label="A usual multisig" className="soft">
                    {usual}
                  </td>
                  <td data-label="Lionmouth">{here}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="know">
          <h2>Before you start</h2>
          <dl>
            {KNOW.map(([title, says]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd className="soft">{says}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="last">
          <div className="words">
            <h2>Three signers is enough to begin</h2>
            <p>Name them, choose how many must match, and send them one link.</p>
            <Link href="/new" className="btn">
              Create a vault
            </Link>
          </div>
          <div className="scene">
            <Ring
              count={3}
              parts={vaultParts("last", NOBODY, false)}
              seats={
                <Seats people={NOBODY} standing={() => "absent"} words={() => "Not here yet"} />
              }
            >
              <span className="cap">Your vault</span>
            </Ring>
          </div>
        </section>
      </main>
      <footer>
        <span className="soft">
          The name comes from the stone lions' mouths of Venice, letterboxes that took secret
          letters for the state.
        </span>
        <a href={SOURCE} target="_blank" rel="noreferrer">
          Source code
        </a>
        <a href={`${SOURCE}/blob/main/docs/architecture.md`} target="_blank" rel="noreferrer">
          How it is built
        </a>
        <a href={`${SOURCE}/blob/main/docs/testnet.md`} target="_blank" rel="noreferrer">
          Real vaults on testnet
        </a>
      </footer>
    </div>
  );
}

/** Three parts that turn into place and close, once, when the page opens. */
function HeroRing() {
  const [joined, setJoined] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setJoined(true), 500);
    return () => clearTimeout(timer);
  }, []);
  const parts = vaultParts("hello", TEAM, joined).map((part, index) => ({
    ...part,
    spin: joined ? 0 : (1 - index) * 0.5,
  }));
  return (
    <div className="scene">
      <Ring
        count={3}
        parts={parts}
        seats={<Seats people={TEAM} standing={() => "plain"} words={() => "Signer"} />}
      >
        <Needed needed={2} of={3} />
      </Ring>
    </div>
  );
}

const SAME = ["ama", "kofi", "esi"].map((signer) => ({
  signer,
  action: usdc("Acme", "5000"),
}));
const STEPS = [
  {
    title: "A signer asks",
    says: "They name what needs doing, such as Invoice 1042. They don't say who gets paid or how much, so there is nothing to wave through.",
    question: demoQuestion({ id: 2 }),
  },
  {
    title: "Everyone answers alone",
    says: "Each signer looks at their own copy, writes what should happen, and signs that one sentence with their wallet.",
    question: demoQuestion({ id: 3, sealedBy: ["ama"] }),
  },
  {
    title: "The answers stay locked",
    says: "Each answer is locked in the signer's own browser. A public network publishes the key at the time you set. Until then nobody can read them, and that includes us.",
    question: demoQuestion({ id: 4, sealedBy: ["ama", "kofi", "esi"] }),
  },
  {
    title: "Enough match, and it happens",
    says: "The vault counts the matches itself. All the same: done at once. Someone differs or doesn't answer: it waits, and any signer can stop it. Too few match: nothing happens.",
    question: { ...decide(SAME), id: 5 },
  },
];

function Steps() {
  return (
    <section className="steps">
      <h2>One request, from start to finish</h2>
      <ol>
        {STEPS.map(({ title, says, question }) => (
          <li key={title}>
            <Ring
              parts={partsOf("steps", question, TEAM, { joined: question.status === "done" })}
            />
            <h3>{title}</h3>
            <p className="soft">{says}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const COMPARISON = [
  [
    "What a signer does",
    "Approves a transaction that someone else wrote",
    "Writes the payment or the call, from what they know themselves",
  ],
  [
    "If one signer is fooled",
    "The others are asked to approve the same mistake",
    "Their answer doesn't match, and everyone sees it",
  ],
  [
    "What it can touch",
    "Any address in the transaction",
    "Only the payees and contracts that everyone agreed to when the vault was made",
  ],
  [
    "What the wallet shows",
    "Often a hash, or a transaction few people can read",
    "One plain sentence with every detail in it, then a second approval to hand it in",
  ],
  [
    "If a signer objects",
    "They don't sign, and the others can still go ahead",
    "While a decision waits, any one signer can stop it",
  ],
] as const;

const KNOW = [
  [
    "Who you need",
    "Between 3 and 15 signers, each with their own Stellar wallet. You can be in as many vaults as you like.",
  ],
  [
    "The words we use",
    "A multisig is a wallet that several people sign for, and we call one a vault. Your own wallet is an app that keeps your key and signs for you. A payee is someone the vault can pay, and a contract is a program on Stellar that it can call. A vault holds XLM, which is Stellar's own money, or USDC, which follows the dollar.",
  ],
  [
    "Who pays the fees",
    "We do. Asking, signing, paying, calling and adding money through this app cost the signers nothing.",
  ],
  [
    "It runs on Stellar's test network",
    "The contract hasn't been audited yet, so it holds test money only. You can get some for free in the app.",
  ],
  [
    "What it can't do",
    "If enough signers are fooled in the same way, or work together, their answers match. Even then the vault only reaches the payees and contracts on its lists. One signer alone can never make it do anything, but they could keep stopping whatever waits.",
  ],
  [
    "Quantum-safe keys",
    "A signer can answer with a key that a quantum computer couldn't work out (ML-DSA-65), and the vault checks it. Wallet apps don't have such keys yet, so for now only our test wallets do. The rest of Stellar isn't quantum-safe yet either.",
  ],
  [
    "What isn't there yet",
    "A vault's signers, payees and contracts are fixed when it is made. To change them, you make a new vault. Contracts that take money through an allowance don't work with a vault yet.",
  ],
] as const;
