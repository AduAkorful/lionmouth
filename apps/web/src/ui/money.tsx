import { type CSSProperties, Fragment } from "react";

import type { Headline as Words } from "../vault/action.ts";

/** Tells the styles how long a number is, so it always fits in a ring's mouth. */
export const sized = (length: number) => ({ "--n": length }) as CSSProperties;

/** What an answer comes down to, as it stands in a ring's mouth. */
export function Headline({ of: { large, small } }: { of: Words }) {
  return (
    <>
      <span className="num" style={sized(large.length)}>
        {large}
      </span>
      <span className="cap">
        {small.map((line, index) => (
          <Fragment key={index}>
            {index > 0 && <br />}
            {line}
          </Fragment>
        ))}
      </span>
    </>
  );
}
