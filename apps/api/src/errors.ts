/** The answer is no, and trying the same thing again won't change it. */
export class Refused extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Something outside our control isn't working. Trying again later is safe, even if a call did get
 * through: the vault counts no answer twice and pays nothing twice.
 */
export class Unavailable extends Error {}

/** There is no Lionmouth vault at this address. */
export class NotAVault extends Error {
  constructor() {
    super("There is no Lionmouth vault at this address.");
  }
}
