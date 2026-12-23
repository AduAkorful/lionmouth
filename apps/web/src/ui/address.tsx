import { Fragment } from "react";

/**
 * A whole address, set in groups of four so two of them can be compared by eye. The gaps are only
 * drawn, so copying it gives the address itself.
 */
export function Address({ of }: { of: string }) {
  return (
    <span className="mono soft address-text">
      {of.match(/.{1,4}/g)?.map((group, i) => (
        <Fragment key={i}>
          <span>{group}</span>
          <wbr />
        </Fragment>
      ))}
    </span>
  );
}
