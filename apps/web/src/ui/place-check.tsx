/** What Stellar says about an address while it is typed in. */
import { StrKey } from "@stellar/stellar-sdk";

import { useInterface } from "../calls/interface.ts";
import { useReception } from "../data/reception.ts";
import { reasonOf, short } from "../data/words.ts";
import { Face } from "./face.tsx";

/** Fifty-six letters is a whole address. Anything shorter is still being typed. */
const isComplete = (address: string) => address.length >= 56;

export function PayeeCheck({ address, assets }: { address: string; assets: readonly string[] }) {
  const valid = StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address);
  const { closed, unused } = useReception(valid ? address : null, assets);
  if (!valid) {
    return (
      isComplete(address) && (
        <p className="small hint wide">
          This isn't a Stellar address. It has 56 letters and digits, and starts with G or C. A
          phone or bank number doesn't work.
        </p>
      )
    );
  }
  return (
    <>
      <p className="small soft wide key">
        <Face of={address} /> {short(address)}
      </p>
      {closed.length > 0 ? (
        <p className="small hint wide">
          This address can't receive {closed.join(" or ")} yet. Its owner has to set that up before
          you pay them.
        </p>
      ) : (
        unused && (
          <p className="small hint wide">
            Nobody has used this address yet, so check it twice. Its first payment has to be at
            least 1 XLM.
          </p>
        )
      )}
    </>
  );
}

export function ContractCheck({ address }: { address: string }) {
  const valid = StrKey.isValidContract(address);
  const { data, error } = useInterface(valid ? address : null);
  if (!valid) {
    return (
      isComplete(address) && (
        <p className="small hint wide">
          This isn't a contract's address. It has 56 letters and digits, and starts with C.
        </p>
      )
    );
  }
  if (error) return <p className="small hint wide">{reasonOf(error)}</p>;
  const names = data?.functions.map(({ name }) => name) ?? [];
  return (
    <p className="small soft wide whole" role="status">
      {!data
        ? "Reading from Stellar what it can do."
        : names.length === 0
          ? "It has no functions that a multisig could call."
          : `On Stellar it has ${names.length === 1 ? "one function" : `${names.length} functions`}: ${names.slice(0, SOME).join(", ")}${names.length > SOME ? " and more" : ""}.`}
    </p>
  );
}

const SOME = 5;
