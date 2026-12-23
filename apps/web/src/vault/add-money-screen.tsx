import { formatAmount, parseAmount } from "@lionmouth/shared";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { Link } from "wouter";

import { useAccount } from "../account/account-context.tsx";
import { CIRCLE_FAUCET, useBalances } from "../account/account-dialog.tsx";
import { NeedWallet } from "../account/need-wallet.tsx";
import { useWallet } from "../account/use-wallet.ts";
import { api, ApiError } from "../data/api.ts";
import { writeDeposit } from "../data/calls.ts";
import { useShowVault } from "../data/queries.ts";
import { explorer, list, reasonOf } from "../data/words.ts";
import { amountHint, AmountInput, finished } from "../ui/amount-input.tsx";
import { Button } from "../ui/button.tsx";
import { CopyButton } from "../ui/copy.tsx";
import { Hint, useHint } from "../ui/hint.tsx";
import { usePage } from "../ui/page.ts";
import { QrCode } from "../ui/qr.tsx";
import { fund } from "../wallet/account.ts";
import type { Wallet } from "../wallet/index.ts";
import { Holdings } from "./holdings.tsx";
import { useVaultHere } from "./vault-context.tsx";

export function AddMoneyScreen() {
  const { vault } = useVaultHere();
  const wallet = useWallet();
  const heading = usePage("Add money");
  return (
    <main className="page">
      <h1 ref={heading} tabIndex={-1}>
        Add money
      </h1>
      <p className="soft wide">
        Anyone can pay into the vault. Money only leaves it when enough signers write the same
        answer.
      </p>
      <div className="held start">
        <Holdings assets={vault.assets} />
      </div>
      <div className="halves">
        <section>
          <h2>From your wallet</h2>
          {wallet ? <Deposit wallet={wallet} /> : <NeedWallet>to send from it.</NeedWallet>}
        </section>
        <section>
          <h2>From somewhere else</h2>
          <p className="soft">
            Send {list(vault.assets.map(({ code }) => code))} on Stellar's test network to this
            address. Anything else could be lost.
          </p>
          <div className="address">
            <QrCode text={vault.id} label="The vault's address as a code to scan" />
            <div>
              <p className="mono whole">{vault.id}</p>
              <CopyButton text={vault.id}>Copy the address</CopyButton>
            </div>
          </div>
          <p className="small soft">
            It starts with C because the vault is a contract. Some wallets and exchanges can only
            send to addresses that start with G. If yours is one of them, send it to your own wallet
            first.
          </p>
        </section>
      </div>
    </main>
  );
}

/** Nobody should send their money twice because a reply got lost. */
const LOST =
  "Lionmouth's server didn't answer, so the money may have gone through. Look at both balances before you send it again.";

interface Sent {
  /** Null if someone sent the very same transaction before. */
  hash: string | null;
  amount: string;
  code: string;
}

function Deposit({ wallet }: { wallet: Wallet }) {
  const { vault } = useVaultHere();
  const { signTransaction } = useAccount();
  const showVault = useShowVault();
  const balances = useBalances(wallet.address);
  const [code, setCode] = useState(vault.assets[0]!.code);
  const [amount, setAmount] = useState("");
  const [hint, setHint] = useHint();
  const [step, setStep] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const asset = vault.assets.find((asset) => asset.code === code)!;
  const write = (units: bigint) => `${formatAmount(units, asset.decimals)} ${code}`;
  const { data } = balances;
  const [held, free] = !data
    ? [null, null]
    : code === "XLM"
      ? [data.xlm, data.xlmToSend]
      : code === "USDC"
        ? [data.usdc, data.usdc]
        : [null, null];

  const getMoney = useMutation({
    mutationFn: () => fund(wallet.address),
    onSettled: () => balances.refetch(),
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (step) return;
    const units = parseAmount(finished(amount), asset.decimals);
    const problem =
      units === null
        ? amountHint(amount)
        : held !== null && units > held
          ? `This wallet holds ${write(held)}.`
          : free !== null && units > free
            ? `Your wallet has to keep a little XLM. You can send up to ${write(free)}.`
            : null;
    if (units === null || problem) {
      setHint(problem);
      field.current?.focus();
      return;
    }
    setHint(null);
    setSent(null);
    const typed = formatAmount(units, asset.decimals);
    let left = false;
    try {
      setStep("Writing it down for your wallet.");
      const written = await writeDeposit(vault.id, wallet.address, code, typed);
      setStep("Waiting for your wallet.");
      const words = `Send ${typed} ${code} from this wallet to ${vault.name}. Lionmouth pays the network fee.`;
      const transaction = await signTransaction(written, words);
      setStep("Sending it.");
      left = true;
      const reply = await api.send(vault.id, { transaction });
      showVault(reply.vault);
      setAmount("");
      setSent({ hash: reply.transaction, amount: typed, code });
    } catch (error) {
      const lost = left && error instanceof ApiError && error.code === "Offline";
      setHint(lost ? LOST : reasonOf(error));
    } finally {
      setStep(null);
      void balances.refetch();
    }
  };

  return (
    <form className="words" onSubmit={(event) => void submit(event)} noValidate>
      <div className="row tight">
        <AmountInput
          label="Amount"
          inputRef={field}
          value={amount}
          decimals={asset.decimals}
          onChange={(value) => {
            setAmount(value);
            setHint(null);
          }}
          onRefuse={setHint}
          wrong={hint ? "deposit-hint" : undefined}
        />
        <select
          className="box code"
          aria-label="Currency"
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setHint(null);
          }}
        >
          {vault.assets.map(({ code }) => (
            <option key={code}>{code}</option>
          ))}
        </select>
      </div>
      <p className="soft">
        {balances.error
          ? reasonOf(balances.error)
          : !balances.data
            ? "Reading your balance."
            : held !== null
              ? `Your wallet holds ${write(held)}.`
              : `Your wallet isn't set up for ${code} yet. Open your account at the top of the page to set it up.`}
      </p>
      <div className="row">
        <Button type="submit" className="btn" busy={step !== null}>
          Send to the vault
        </Button>
        {code === "XLM" ? (
          <Button className="link" busy={getMoney.isPending} onClick={() => getMoney.mutate()}>
            {getMoney.isPending ? "Asking for test XLM" : "Get test XLM"}
          </Button>
        ) : (
          code === "USDC" && (
            <a className="link" href={CIRCLE_FAUCET} target="_blank" rel="noreferrer">
              Get test USDC from Circle
            </a>
          )
        )}
      </div>
      <Hint id="deposit-hint" busy={step}>
        {hint ?? (getMoney.error && reasonOf(getMoney.error))}
      </Hint>
      {/* Always here, because only what appears inside it is read out. */}
      <div role="status" className="whole-width">
        {sent && (
          <div className="note">
            <span>
              Sent. {sent.amount} {sent.code} went into {vault.name}.
            </span>
            {sent.hash && (
              <a
                className="link"
                href={explorer.transaction(sent.hash)}
                target="_blank"
                rel="noreferrer"
              >
                See it on Stellar
              </a>
            )}
            <Link href="/" className="link">
              Back to requests
            </Link>
          </div>
        )}
      </div>
    </form>
  );
}
