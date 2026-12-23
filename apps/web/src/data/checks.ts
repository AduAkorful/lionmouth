/** Checks that run by themselves, against what Stellar says. */
import type { SetupView, VaultView } from "@lionmouth/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { factsOfSetup } from "./facts.ts";
import { vaultKey } from "./queries.ts";
import { compare, compareFacts } from "./reads.ts";

/** Our backend hears what happened on Stellar a few seconds late. */
const NEWS_TAKES = 12_000;

/** The first thing our backend shows differently from the vault itself, or null if nothing is. */
export function useComparison(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["compare", id],
    queryFn: async () => {
      const look = () => compare(queryClient.getQueryData<VaultView>(vaultKey(id))!);
      if ((await look()) === null) return null;
      await new Promise((resolve) => setTimeout(resolve, NEWS_TAKES));
      return look();
    },
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

/** How a new vault differs from what its signers signed, or null if it doesn't. */
export const useNewVault = (setup: SetupView | undefined) =>
  useQuery({
    queryKey: ["new-vault", setup?.id, setup?.vault],
    queryFn: () => compareFacts(setup!.vault!, factsOfSetup(setup!)),
    enabled: !!setup?.vault,
    refetchInterval: ({ state }) => (state.data === undefined ? 5_000 : false),
    refetchOnWindowFocus: false,
  });
