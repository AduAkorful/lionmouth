import { useSyncExternalStore } from "react";

import { current, subscribe, type Wallet } from "../wallet/index.ts";

/** The connected wallet, or null. Every screen that shows it changes when it does. */
export const useWallet = (): Wallet | null => useSyncExternalStore(subscribe, current);
