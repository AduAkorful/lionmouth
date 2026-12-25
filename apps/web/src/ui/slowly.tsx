import { type ReactNode, useEffect, useState } from "react";

/** How long Stellar's test network usually needs at most, in milliseconds. */
const USUAL = 8_000;

/**
 * For the time that test money takes to come: mostly a few seconds, but sometimes more than half a
 * minute. Says what it is given at first, and later why nothing seems to happen.
 */
export function Slowly({ children }: { children?: ReactNode }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), USUAL);
    return () => clearTimeout(timer);
  }, []);
  return slow ? "The test network is slow right now. This can take a minute." : children;
}
