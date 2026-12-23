import { LIMITS } from "@lionmouth/shared";
import { useState } from "react";

import { fieldOf, person, type PersonDraft, VAULT_NAME, withSigners } from "./draft.ts";
import { Field, type FieldStepProps } from "./step.tsx";

interface PeopleProps extends FieldStepProps {
  /** The wallet of whoever is making the vault, if they have connected one. */
  wallet: string | null;
}

/** The vault's name and its signers. */
export function PeopleStep({ draft, onChange, wrong, wallet }: PeopleProps) {
  const { signers } = draft;
  const [fixing, setFixing] = useState<ReadonlySet<number>>(
    () => new Set(signers.filter((signer) => signer.wallet).map(({ key }) => key)),
  );
  const change = (next: PersonDraft) =>
    onChange({
      ...draft,
      signers: signers.map((signer) => (signer.key === next.key ? next : signer)),
    });
  const fix = (signer: PersonDraft, index: number) => {
    setFixing(new Set(fixing).add(signer.key));
    if (index === 0 && wallet) change({ ...signer, wallet });
    // The button that was pressed is gone by then.
    setTimeout(() => document.getElementById(fieldOf("signers", index, "address"))?.focus());
  };
  const free = (signer: PersonDraft, index: number) => {
    setFixing(new Set([...fixing].filter((key) => key !== signer.key)));
    change({ ...signer, wallet: "" });
    setTimeout(() => document.getElementById(fieldOf("signers", index, "name"))?.focus());
  };
  return (
    <>
      <p>
        A vault is a wallet that several people sign for. Name everyone who should sign, including
        yourself. You'll get one link to send them, and each of them joins with their own wallet.
      </p>
      <Field
        id={VAULT_NAME}
        label="What is the vault called?"
        placeholder="Such as Studio vault"
        value={draft.name}
        wrong={wrong}
        onChange={(name) => onChange({ ...draft, name })}
      />
      <fieldset>
        <legend>Its signers</legend>
        <div className="people">
          {signers.map((signer, index) => {
            const called = signer.name.trim() || `signer ${index + 1}`;
            return (
              <div key={signer.key} className="person">
                <Field
                  id={fieldOf("signers", index, "name")}
                  label={index === 0 ? "Your name" : `Signer ${index + 1}`}
                  placeholder={index === 0 ? "Such as Ama" : "Their name"}
                  value={signer.name}
                  wrong={wrong}
                  onChange={(name) => change({ ...signer, name })}
                  className={signers.length > LIMITS.signers.min ? "" : "wide"}
                />
                {signers.length > LIMITS.signers.min && (
                  <button
                    type="button"
                    className="link small soft"
                    aria-label={`Remove ${called}`}
                    onClick={() =>
                      onChange(
                        withSigners(
                          draft,
                          signers.filter(({ key }) => key !== signer.key),
                        ),
                      )
                    }
                  >
                    Remove
                  </button>
                )}
                {fixing.has(signer.key) ? (
                  <>
                    <Field
                      address
                      id={fieldOf("signers", index, "address")}
                      label={`The only wallet that can join as ${called}`}
                      placeholder="Its address, which starts with G"
                      value={signer.wallet}
                      wrong={wrong}
                      onChange={(wallet) => change({ ...signer, wallet })}
                      className="wide"
                    />
                    <button
                      type="button"
                      className="link small soft wide"
                      onClick={() => free(signer, index)}
                    >
                      Let anyone with the link join as {called}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="link small soft wide"
                    onClick={() => fix(signer, index)}
                  >
                    Only let one wallet join as {called}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {signers.length < LIMITS.signers.max && (
          <button
            type="button"
            className="link"
            onClick={() => onChange(withSigners(draft, [...signers, person()]))}
          >
            Add another signer
          </button>
        )}
      </fieldset>
    </>
  );
}
