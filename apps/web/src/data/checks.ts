/** Checks that run by themselves, against what Stellar says. */
import type { SetupView, VaultView } from "@lionmouth/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { load } from "../wallet/load.ts";
import { factsOfSetup } from "./facts.ts";
import { vaultKey } from "./queries.ts";
import { compare, compareFacts } from "./stellar.ts";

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

/** The names of the seats in an invite that nobody can have signed for. */
export const useForged = (setup: SetupView) =>
  useQuery({
    queryKey: ["forged", setup.id, setup.terms, setup.seats],
    queryFn: async () => (await load(import("../setup/forged.ts"))).forgedSeats(setup),
    // The seats of an invite change one at a time, and what was found so far still stands.
    placeholderData: (before) => before,
    staleTime: Infinity,
  });

/** How a new vault differs from what its signers signed, or null if it doesn't. */
export const useNewVault = (setup: SetupView | undefined) =>
  useQuery({
    queryKey: ["new-vault", setup?.id, setup?.vault],
    queryFn: () => compareFacts(setup!.vault!, factsOfSetup(setup!)),
    enabled: !!setup?.vault,
    refetchInterval: ({ state }) => (state.data === undefined ? 5_000 : false),
    refetchOnWindowFocus: false,
  });
