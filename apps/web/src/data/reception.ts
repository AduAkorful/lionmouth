import { useQueries } from "@tanstack/react-query";

import { canReceive } from "../wallet/account.ts";

interface Reception {
  /** The assets this address would refuse, because its owner hasn't set them up. */
  closed: string[];
  /** Nobody has used this address yet, so it could be a mistake. */
  unused: boolean;
}

/** What would happen to a payment to this address. Null while there is no address to look at. */
export function useReception(wallet: string | null, codes: readonly string[]): Reception {
  const answers = useQueries({
    queries: codes.map((code) => ({
      queryKey: ["can-receive", wallet, code],
      queryFn: () => canReceive(wallet!, code),
      enabled: wallet !== null,
      staleTime: 30_000,
    })),
  });
  return {
    closed: codes.filter((_, index) => answers[index]?.data === "no"),
    unused: answers.some(({ data }) => data === "unused"),
  };
}
