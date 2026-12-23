import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * False on a page that was drawn when the app was built, for as long as its code is still arriving.
 * Until then nothing on it can answer a tap, so whatever would swallow one has to say so.
 */
export const useAlive = (): boolean =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
