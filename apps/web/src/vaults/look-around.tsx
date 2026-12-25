import { THEFT } from "@lionmouth/shared";
import { Link } from "wouter";

import { peopleOf } from "../data/people.ts";
import { Headline } from "../ui/money.tsx";
import { Needed } from "../ui/needed.tsx";
import { Ring, Seats } from "../ui/ring.tsx";
import { vaultParts } from "../vault/question-parts.ts";

/**
 * A multisig on testnet that `scripts/app-payment.ts` made with the hosted app on 25 December 2026. Its
 * signers' keys were thrown away afterwards, so none of this can change any more. That way nobody has to
 * wait for the server to see it here.
 */
const EXAMPLE = {
  id: "CCVGIX73UG2O2J7CUC2P3CLM544DFRQ3IMVMHLQZKGN3EUNUMGK72YJU",
  name: "Studio money",
  needed: 2,
  people: peopleOf(
    [
      { name: "Ama", wallet: "GAEBD36Z3DZMRLUQ2H2DA2VV32CLKU7GK2SFFEPVAT756H5HJLHDPH7I" },
      { name: "Kofi", wallet: "GCIMTJC2YEZRQRI66PE5QRKMPQ5LMIBYZ7TDFKYBZFZF3N3SXBYTRTMC" },
      { name: "Esi", wallet: "GCV3ZV33VXCU3NT4CC4G3QDESDIXOLXEEVNDQTLEOXHQUP7TFEZDKQYB" },
    ],
    null,
  ),
};
const VICTIMS = peopleOf(
  THEFT.signers.map((name) => ({ name, wallet: name })),
  null,
);

/** What there is to do here for someone who hasn't connected a wallet, and may not have one. */
export function LookAround() {
  return (
    <section className="look">
      <h2>Look around without a wallet</h2>
      <div className="vaults">
        <Link href={`/v/${EXAMPLE.id}`} className="card">
          <Ring
            parts={vaultParts(EXAMPLE.id, EXAMPLE.people, true)}
            count={EXAMPLE.people.length}
            seats={<Seats people={EXAMPLE.people} standing={() => "plain"} />}
          >
            <Needed needed={EXAMPLE.needed} of={EXAMPLE.people.length} />
          </Ring>
          <div>
            <h3>Open an example multisig</h3>
            <p className="soft">
              See what its signers asked for and what each of them wrote. Esi was sent false bills.
            </p>
          </div>
        </Link>
        <Link href="/thief" className="card">
          <Ring
            parts={vaultParts("thief", VICTIMS, true)}
            count={VICTIMS.length}
            seats={<Seats people={VICTIMS} standing={() => "plain"} />}
          >
            <Headline of={{ large: "0", small: ["XLM stolen"] }} />
          </Ring>
          <div>
            <h3>Try to rob one</h3>
            <p className="soft">You are the thief. Send a false bill, or use a stolen key.</p>
          </div>
        </Link>
      </div>
    </section>
  );
}
