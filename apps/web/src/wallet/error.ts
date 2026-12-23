export type WalletErrorCode =
  "declined" | "wrong-network" | "wrong-account" | "wrong-signature" | "not-installed" | "failed";

/** A wallet couldn't do what was asked. The message is written for the person using it. */
export class WalletError extends Error {
  readonly code: WalletErrorCode;

  constructor(code: WalletErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}
