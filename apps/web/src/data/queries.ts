import type { GameView, SetupView, VaultView } from "@lionmouth/shared";
import { QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { API, api, ApiError, flawIn } from "./api.ts";

export const queries = new QueryClient({
  defaultOptions: {
    queries: {
      // A refusal is an answer. Only a connection that failed is worth another try.
      retry: (failures, error) =>
        failures < 2 && (!(error instanceof ApiError) || error.code === "Offline"),
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      // Without a connection these fail at once, and the screen can say so.
      networkMode: "always",
    },
    // They would wait for a connection otherwise, and then ask for a signature out of nowhere.
    mutations: { networkMode: "always" },
  },
});

export const vaultKey = (id: string) => ["vault", id];
const setupKey = (id: string) => ["setup", id];

/** After this long without the live connection, the page says so. */
const PATIENCE = 6_000;
/** Between two attempts, if the browser gave up on the connection itself. */
const AGAIN = 4_000;

/** A vault as the backend sees it, kept up to date for as long as the screen is open. */
export function useVault(id: string) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: vaultKey(id), queryFn: () => api.vault(id) });
  const [offline, setOffline] = useState(false);
  const found = query.data !== undefined;

  useEffect(() => {
    if (!found) return;
    let source: EventSource;
    let again: ReturnType<typeof setTimeout> | undefined;
    let patience: ReturnType<typeof setTimeout> | undefined;
    const heard = () => {
      clearTimeout(patience);
      patience = undefined;
      setOffline(false);
    };
    const listen = () => {
      source = new EventSource(`${API}/vaults/${id}/live`);
      source.addEventListener("open", heard);
      source.addEventListener("vault", (event) => {
        const vault = JSON.parse(event.data as string) as VaultView;
        if (flawIn(id, vault)) return;
        heard();
        queryClient.setQueryData(vaultKey(id), vault);
      });
      source.addEventListener("error", () => {
        patience ??= setTimeout(() => setOffline(true), PATIENCE);
        if (source.readyState === EventSource.CLOSED) again = setTimeout(listen, AGAIN);
      });
    };
    listen();
    return () => {
      source.close();
      clearTimeout(again);
      clearTimeout(patience);
    };
  }, [id, found, queryClient]);

  return { vault: query.data, error: query.error, retry: query.refetch, offline };
}

/** Shows a vault the backend just sent back, without waiting for the live update. */
export function useShowVault(): (vault: VaultView) => void {
  const queryClient = useQueryClient();
  return useCallback((vault) => queryClient.setQueryData(vaultKey(vault.id), vault), [queryClient]);
}

export function useWalletVaults(wallet: string | null) {
  return useQuery({
    queryKey: ["wallet", wallet],
    queryFn: () => api.wallet(wallet!),
    enabled: wallet !== null,
    refetchInterval: 15_000,
  });
}

/** A vault that is waiting for its signers. Others are joining too, so it is asked again often. */
export function useSetup(id: string) {
  return useQuery({
    queryKey: setupKey(id),
    queryFn: () => api.setup(id),
    refetchInterval: ({ state: { data, error } }) =>
      data?.vault || (error instanceof ApiError && error.code === "NoSetup") ? false : 4_000,
  });
}

export function useShowSetup(): (setup: SetupView) => void {
  const queryClient = useQueryClient();
  return useCallback((setup) => queryClient.setQueryData(setupKey(setup.id), setup), [queryClient]);
}

const gameKey = (id: string) => ["game", id];

/** A game of the thief demo. It moves by itself, so it is asked again every other second. */
export function useGame(id: string) {
  return useQuery({
    queryKey: gameKey(id),
    queryFn: () => api.game(id),
    refetchInterval: ({ state: { error } }) =>
      error instanceof ApiError && error.code === "NoGame" ? false : 2_000,
  });
}

export function useShowGame(): (game: GameView) => void {
  const queryClient = useQueryClient();
  return useCallback((game) => queryClient.setQueryData(gameKey(game.id), game), [queryClient]);
}
