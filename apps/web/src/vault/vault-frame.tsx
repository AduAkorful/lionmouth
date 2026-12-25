import { type CSSProperties, type ReactNode, useMemo } from "react";
import { Link, Route, Switch, useRoute } from "wouter";

import { useWallet } from "../account/use-wallet.ts";
import { ApiError } from "../data/api.ts";
import { useComparison } from "../data/checks.ts";
import { useVault } from "../data/queries.ts";
import { reasonOf } from "../data/words.ts";
import { useNow } from "../ui/clock.tsx";
import { Header } from "../ui/header.tsx";
import { Message } from "../ui/not-found.tsx";
import { AddMoneyScreen } from "./add-money-screen.tsx";
import { AllowedScreen, nameOfAllowed } from "./allowed-screen.tsx";
import { AskScreen } from "./ask-screen.tsx";
import { QuestionScreen } from "./question-screen.tsx";
import { RequestsScreen } from "./requests-screen.tsx";
import { RulesScreen } from "./rules-screen.tsx";
import { SignersScreen } from "./signers-screen.tsx";
import { hasEmptyLists, hasSealed, needsFirstStep, stageOf } from "./tally.ts";
import { hereFor, VaultContext, useVaultHere } from "./vault-context.tsx";
import { VaultSwitcher } from "./vault-switcher.tsx";

/** Everything about one vault: finds it, keeps it up to date, and shows the screen asked for. */
export function VaultFrame({ id }: { id: string }) {
  const wallet = useWallet();
  const { vault, error, retry, offline } = useVault(id);
  const address = wallet?.address ?? null;
  const here = useMemo(() => vault && hereFor(vault, address), [vault, address]);

  if (!here) {
    return (
      <>
        <Header />
        {error ? (
          <Message
            title="This multisig can't be shown"
            onRetry={
              error instanceof ApiError && error.code === "Offline" ? () => void retry() : undefined
            }
          >
            {reasonOf(error)}
          </Message>
        ) : (
          <p className="loading" role="status">
            Reading the multisig
          </p>
        )}
      </>
    );
  }
  const mine = here.me && ({ "--me": here.me.colour } as CSSProperties);
  return (
    <VaultContext value={here}>
      <div className="inside" style={mine ?? {}}>
        <VaultHeader />
        {offline && (
          <p className="note bad slim" role="status">
            <span>
              The connection to Lionmouth was lost, so this may be out of date. Trying again.
            </span>
          </p>
        )}
        <TrustNotice offline={offline} />
        <Switch>
          <Route path="/" component={RequestsScreen} />
          <Route path="/ask" component={AskScreen} />
          <Route path="/q/:question">
            {({ question }) => <QuestionScreen key={question} id={Number(question)} />}
          </Route>
          <Route path="/signers" component={SignersScreen} />
          <Route path="/allowed" component={AllowedScreen} />
          <Route path="/rules" component={RulesScreen} />
          <Route path="/add-money" component={AddMoneyScreen} />
          <Route>
            <Message title="There is nothing at this address">
              Check the link and try again.
            </Message>
          </Route>
        </Switch>
      </div>
    </VaultContext>
  );
}

function VaultHeader() {
  const { vault, me } = useVaultHere();
  const tabs = [
    ["/", "Requests"],
    ["/signers", "Signers"],
    ["/allowed", nameOfAllowed(vault)],
    ["/rules", "Rules"],
  ] as const;
  const now = useNow();
  const toSign = me
    ? vault.questions.filter(
        (question) => stageOf(question, now) === "sealing" && !hasSealed(question, me),
      ).length
    : 0;
  const [asking] = useRoute("/ask");
  const [home] = useRoute("/");
  const [allowed] = useRoute("/allowed");
  const [signers] = useRoute("/signers");
  // With empty lists a change is all there is to ask for, and these two pages offer that themselves.
  const offered = home ? needsFirstStep(vault) : (allowed || signers) && hasEmptyLists(vault);
  const [inRequest] = useRoute("/q/:question");
  return (
    <Header {...(me && { colour: me.colour })}>
      <VaultSwitcher />
      <nav aria-label="Multisig">
        {tabs.map(([path, name]) => (
          <Tab key={path} path={path} also={path === "/" && inRequest}>
            {name}
            {path === "/" && toSign > 0 && (
              <span className="count">
                {toSign}
                <span className="hidden"> to sign</span>
              </span>
            )}
          </Tab>
        ))}
      </nav>
      {me && !asking && !offered && (
        <Link
          href="/ask"
          className={home ? "btn slim line" : "btn slim line roomy"}
          aria-label="Ask the signers"
        >
          <span>
            Ask<span className="roomy"> the signers</span>
          </span>
        </Link>
      )}
    </Header>
  );
}

function Tab({ path, also, children }: { path: string; also: boolean; children: ReactNode }) {
  const [here] = useRoute(path);
  return (
    <Link href={path} aria-current={here || also ? "page" : undefined}>
      {children}
    </Link>
  );
}

function TrustNotice({ offline }: { offline: boolean }) {
  const { vault, me } = useVaultHere();
  const wallet = useWallet();
  const { data: difference, error } = useComparison(vault.id);
  const [onRules] = useRoute("/rules");
  const usedToSign = vault.questions.some(({ former }) =>
    former?.signers.some((signer) => signer.wallet === wallet?.address),
  );
  return (
    <>
      {difference && (
        <p className="note bad slim" role="alert">
          <span>
            <b>Don't sign anything here.</b> What this page shows isn't what the multisig itself
            says on Stellar. {difference}
          </span>
        </p>
      )}
      {/* One notice about the connection is enough, and the rules have a line of their own for this. */}
      {error && !difference && !offline && !onRules && (
        <p className="note slim" role="status">
          <span>
            Your browser couldn't reach Stellar to check this page. It tries again in a minute.
          </span>
        </p>
      )}
      {!me && (
        <p className="note slim">
          <span>
            You're looking in.{" "}
            {!wallet
              ? "If you are one of the signers, connect the wallet you sign with."
              : usedToSign
                ? "The signers have changed, and this wallet isn't one of them any more."
                : "This wallet isn't one of the multisig's signers, so it can't answer or stop anything."}
          </span>
        </p>
      )}
    </>
  );
}
