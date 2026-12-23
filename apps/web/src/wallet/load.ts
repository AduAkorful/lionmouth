import { WalletError } from "./error.ts";

/** Waits for a part of the app that is only fetched when it is needed. */
export async function load<T>(part: Promise<T>): Promise<T> {
  try {
    return await part;
  } catch (cause) {
    throw new WalletError(
      "failed",
      "Part of Lionmouth didn't load. Check your connection, then reload this page.",
      { cause },
    );
  }
}
