/** The answer is no, and trying the same thing again won't change it. */
export class Refused extends Error {
  readonly code: string;
  /** What another contract said, if the vault only passed its refusal on. Such as "Contract, #3". */
  readonly reason: string | null;

  constructor(code: string, message: string, reason: string | null = null) {
    super(message);
    this.code = code;
    this.reason = reason;
  }
}

/**
 * Something outside our control isn't working. Trying again later is safe, even if a call did get
 * through: the vault counts no answer twice and pays nothing twice.
 */
export class Unavailable extends Error {}

/** There is no vault at this address that we work with. */
export class NotAVault extends Error {
  constructor(message = "There is no Lionmouth multisig at this address.") {
    super(message);
  }
}

/** There is no setup with this id, or not any more. */
export class NoSetup extends Error {
  constructor() {
    super(
      "There is no such invite. It may have been cancelled, or not finished within 30 days. Ask whoever sent it for a new one.",
    );
  }
}

/** The owner code is missing or wrong. */
export class NotYours extends Error {
  constructor() {
    super("Only the browser that started this multisig can do this.");
  }
}

/** There is no game with this id in the thief demo, or not any more. */
export class NoGame extends Error {
  constructor() {
    super("This game is over. Start another one.");
  }
}
