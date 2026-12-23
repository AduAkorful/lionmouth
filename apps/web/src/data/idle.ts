/** No later than this, in milliseconds, however busy the browser is. */
const PATIENCE = 600;

/** Does something once the browser has nothing more urgent to do. The returned function calls it off. */
export function whenIdle(work: () => void, patience = PATIENCE): () => void {
  // Safari can't tell when it is idle.
  if (typeof requestIdleCallback !== "function") {
    const timer = setTimeout(work, 1);
    return () => clearTimeout(timer);
  }
  const request = requestIdleCallback(work, { timeout: patience });
  return () => cancelIdleCallback(request);
}
