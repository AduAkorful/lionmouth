import { hasJoined, type SetupView } from "@lionmouth/shared";

/** The names of the seats whose signature isn't by the wallet that is said to have taken them. */
export const forgedSeats = ({ id, terms, seats }: SetupView): string[] =>
  seats
    .filter(
      ({ wallet, signature, quantumSafe }, seat) =>
        wallet && !hasJoined(id, terms, seat, { wallet, signature: signature ?? "", quantumSafe }),
    )
    .map(({ name }) => name);
