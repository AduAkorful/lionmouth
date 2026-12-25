import type { SetupTerms } from "@lionmouth/shared";

import { lengthInWords } from "../data/time.ts";
import { list, sentence } from "../data/words.ts";
import { Address } from "../ui/address.tsx";
import { Face } from "../ui/face.tsx";

/** Everything the signers agree to, in the words they will need. */
export function TermsTable({ terms, signers = true }: { terms: SetupTerms; signers?: boolean }) {
  return (
    <table className="lines facts">
      <tbody>
        {signers && (
          <>
            <tr>
              <th scope="row">Multisig</th>
              <td>
                <b>{terms.name}</b>
              </td>
            </tr>
            <tr>
              <th scope="row">Signers</th>
              <td>{list(terms.signers.map(({ name }) => name))}</td>
            </tr>
          </>
        )}
        <tr>
          <th scope="row">Acts when</th>
          <td>
            {terms.needed} of the {terms.signers.length} signers write the same answer
          </td>
        </tr>
        <tr>
          <th scope="row">Waits</th>
          <td>
            {sentence(lengthInWords(terms.wait))} if a signer differs or doesn't answer, and any
            signer can stop it
          </td>
        </tr>
        <tr>
          <th scope="row">Holds</th>
          <td>{list(terms.assets)}</td>
        </tr>
        {terms.payees.length + terms.contracts.length === 0 && (
          <tr>
            <th scope="row">Can pay</th>
            <td>Nobody, until the signers add a payee or a contract</td>
          </tr>
        )}
        {terms.payees.length > 0 && (
          <tr>
            <th scope="row">Can only pay</th>
            <td>
              <Addresses list={terms.payees.map(({ name, wallet }) => [name, wallet])} />
            </td>
          </tr>
        )}
        {terms.contracts.length > 0 && (
          <tr>
            <th scope="row">Can only call</th>
            <td>
              <Addresses list={terms.contracts.map(({ name, address }) => [name, address])} />
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function Addresses({ list }: { list: readonly (readonly [name: string, address: string])[] }) {
  return (
    <ul>
      {list.map(([name, address]) => (
        <li key={name}>
          <span className="key">
            <Face of={address} />
            <b>{name}</b>
          </span>
          <Address of={address} />
        </li>
      ))}
    </ul>
  );
}
