import { short } from "../data/words.ts";
import { WalletError } from "./error.ts";

/**
 * Passes a request on, and turns whatever a wallet throws into words its owner can use. `check` is what
 * may be wrong if the wallet doesn't say.
 */
export async function ask<T>(
  label: string,
  request: () => Promise<T>,
  check = "Open it and check that it is unlocked and up to date",
): Promise<T> {
  try {
    return await request();
  } catch (cause) {
    if (cause instanceof WalletError) throw cause;
    const { code, message } = (cause ?? {}) as { code?: unknown; message?: unknown };
    const words = String(message);
    // SEP-43 gives a refusal the code -4, WalletConnect 5000 and most other browser wallets 4001. xBull
    // has only words.
    if (
      [-4, 4001, 5000].includes(Number(code)) ||
      /\b(reject|den[iy]|declin|cancel)/i.test(words)
    ) {
      throw new WalletError(
        "declined",
        `The request was closed or declined in ${label}. Nothing was signed.`,
        { cause },
      );
    }
    if (/\block(ed)?\b/i.test(words)) {
      throw new WalletError("failed", `${label} is locked. Unlock it, then try again.`, { cause });
    }
    if (/\bexpired\b/i.test(words)) {
      throw new WalletError("failed", `${label} didn't answer in time. Try again.`, { cause });
    }
    throw new WalletError("failed", `${label} couldn't do this. ${check}, then try again.`, {
      cause,
    });
  }
}

export const wrongAccount = (label: string, address: string) =>
  new WalletError(
    "wrong-account",
    `${label} is using a different account now. Switch it back to ${short(address)}, or connect ${label} again to use the new one.`,
  );
