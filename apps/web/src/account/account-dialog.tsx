import { ASSETS, formatAmount, type KnownAsset, viewKey } from "@lionmouth/shared";
import { useMutation, useQuery } from "@tanstack/react-query";

import { fund, readAccount, send, writeAccept } from "../data/stellar.ts";
import { reasonOf, short } from "../data/words.ts";
import { CopyButton } from "../ui/copy.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { disconnect, type Wallet } from "../wallet/index.ts";
import { Button } from "../ui/button.tsx";
import { useAccount } from "./account-context.tsx";
import { useReminding } from "../reminders/remind-me.tsx";
import { TestWallets } from "./test-wallets.tsx";
import { Hint } from "../ui/hint.tsx";

const [XLM, USDC] = (["XLM", "USDC"] as const).map((name) =>
  ASSETS.find(({ code }) => code === name)!,
) as [KnownAsset, KnownAsset];
export const CIRCLE_FAUCET = "https://faucet.circle.com";

/** Why they can't be turned on here. */
const NO_REMINDERS = {
  blocked: "Blocked in your browser",
  "home-screen": "Only from the home screen",
  never: "Not in this browser",
} as const;

export const useBalances = (address: string | null) =>
  useQuery({
    queryKey: ["account", address],
    queryFn: () => readAccount(address!),
    enabled: address !== null,
    refetchInterval: 15_000,
  });

export function AccountDialog({ wallet, onClose }: { wallet: Wallet; onClose: () => void }) {
  const { connect, signTransaction } = useAccount();
  const account = useBalances(wallet.address);
  const getMoney = useMutation({
    mutationFn: () => fund(wallet.address),
    onSettled: () => account.refetch(),
  });
  const acceptUsdc = useMutation({
    mutationFn: async () => {
      const written = await writeAccept(wallet.address, USDC.code, USDC.issuer!);
      return send(await signTransaction(written, "Let this wallet hold USDC, issued by Circle."));
    },
    onSettled: () => account.refetch(),
  });
  /** Whoever adds this wallet to a vault needs it, as the vault will know it. */
  const quantumSafe = useQuery({
    queryKey: ["quantum-safe", wallet.address],
    queryFn: async () => viewKey(await wallet.quantumSafe!.key()).value,
    enabled: wallet.quantumSafe !== undefined,
    staleTime: Infinity,
  });
  const { reminding, change: setReminding } = useReminding(wallet.address);
  const problem = account.error ?? getMoney.error ?? acceptUsdc.error ?? setReminding.error;
  const { data } = account;
  const unread = account.error ? "Unknown" : "Reading";

  return (
    <Dialog title={wallet.name ?? wallet.label} onClose={onClose}>
      <div className="whole-width">
        <p className="mono whole">{wallet.address}</p>
        <CopyButton text={wallet.address}>Copy the address</CopyButton>
      </div>
      <table className="lines">
        <tbody>
          <tr>
            <th scope="row">XLM</th>
            <td className="end">{data ? formatAmount(data.xlm, XLM.decimals) : unread}</td>
          </tr>
          <tr>
            <th scope="row">USDC</th>
            <td className="end">
              {!data ? (
                unread
              ) : data.usdc !== null ? (
                formatAmount(data.usdc, USDC.decimals)
              ) : (
                <Button
                  className="link"
                  disabled={!data.exists}
                  busy={acceptUsdc.isPending}
                  onClick={() => acceptUsdc.mutate()}
                >
                  {acceptUsdc.isPending ? "Setting it up" : "Set up USDC"}
                </Button>
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">Reminders on this device</th>
            <td className="end">
              {reminding === "on" || reminding === "off" ? (
                <Button
                  className="link"
                  busy={setReminding.isPending}
                  onClick={() => setReminding.mutate(reminding === "off")}
                >
                  {reminding === "on" ? "Turn off" : "Turn on"}
                </Button>
              ) : (
                NO_REMINDERS[reminding]
              )}
            </td>
          </tr>
          {quantumSafe.data && (
            <tr>
              <th scope="row">Quantum-safe key</th>
              <td className="end">
                <span className="mono">{short(quantumSafe.data)}</span>{" "}
                <CopyButton text={quantumSafe.data}>Copy</CopyButton>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {data && !data.exists && (
        <p className="note bad">
          <span>This wallet is empty, so Stellar doesn't know it yet. Get test XLM first.</span>
        </p>
      )}
      <Hint>{problem && reasonOf(problem)}</Hint>
      <div className="row">
        <Button className="btn slim" busy={getMoney.isPending} onClick={() => getMoney.mutate()}>
          {getMoney.isPending ? "Asking for test XLM" : "Get test XLM"}
        </Button>
        {data?.usdc !== null && data && (
          <a className="link" href={CIRCLE_FAUCET} target="_blank" rel="noreferrer">
            Get test USDC from Circle
          </a>
        )}
      </div>
      <TestWallets title="Switch to" onSwitch={onClose} />
      <div className="row">
        <button
          type="button"
          className="link"
          onClick={() => {
            onClose();
            connect();
          }}
        >
          Use another wallet
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            disconnect();
            onClose();
          }}
        >
          Disconnect
        </button>
      </div>
    </Dialog>
  );
}
