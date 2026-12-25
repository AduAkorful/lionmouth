import { Fragment, type ReactNode } from "react";

/** Links or names as one would say them: "Ama, Kofi and Esi". */
export const Listed = ({ of: all }: { of: readonly ReactNode[] }) =>
  all.map((one, index) => (
    <Fragment key={index}>
      {index > 0 && (index === all.length - 1 ? " and " : ", ")}
      {one}
    </Fragment>
  ));
