import { THEFT } from "@lionmouth/shared";
import { Link } from "wouter";

import { peopleOf } from "../data/people.ts";
import { Headline } from "../ui/money.tsx";
import { Needed } from "../ui/needed.tsx";
import { Ring, Seats } from "../ui/ring.tsx";
import { vaultParts } from "../vault/question-parts.ts";

/**
 * A multisig on testnet that `scripts/app-payment.ts` made on 25 December 2026. Its signers' keys were
 * thrown away afterwards, so none of this can change any more. That way nobody has to wait for the
 * server to see it here.
 */
const EXAMPLE = {
  id: "CAHBTSM2TGUPNMTH4LVXYJCPZYG7KGAMKMHMXE6HDDVT2GGRVUTN4GP2",
  name: "Studio money",
  needed: 2,
  people: peopleOf(
    [
      { name: "Ama", wallet: "GAT3WLAL52TMV2CDM3X5JLOWZBOYVMDPIUESUPD2UUPSUTEZJVEOHZZK" },
      { name: "Kofi", wallet: "GBLX4VDQQVAWRYQH4NVJHYVXM63WSKZS6CWPJ7YY766X5GW6XLRU2WJL" },
      { name: "Esi", wallet: "GCWJEDYPIRSSKGXW5MWMIGDHIRHW57ITTSAIYSIOMTXYLEU36FZUIOGF" },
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
