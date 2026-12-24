import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { Route, Switch } from "wouter";

import { AccountProvider } from "./account/account-context.tsx";
import { whenIdle } from "./data/idle.ts";
import { queries } from "./data/queries.ts";
import { fetchStellar } from "./data/stellar.ts";
import { renew } from "./reminders/device.ts";
import { JoinScreen } from "./setup/join-screen.tsx";
import { NewVaultScreen } from "./setup/new-vault-screen.tsx";
import { NotFound } from "./ui/not-found.tsx";
import { AnswerScreen } from "./vault/question-screen.tsx";
import { VaultFrame } from "./vault/vault-frame.tsx";
import { VaultsScreen } from "./vaults/vaults-screen.tsx";

/** Everything behind the front page. */
export function Inside() {
  useEffect(() => whenIdle(fetchRest), []);
  return (
    <QueryClientProvider client={queries}>
      <AccountProvider>
        <Switch>
          <Route path="/vaults" component={VaultsScreen} />
          <Route path="/new" component={NewVaultScreen} />
          <Route path="/join/:setup">{({ setup }) => <JoinScreen key={setup} id={setup} />}</Route>
          <Route path="/v/:vault" nest>
            {({ vault }) => <VaultFrame key={vault} id={vault} />}
          </Route>
          <Route component={NotFound} />
        </Switch>
      </AccountProvider>
    </QueryClientProvider>
  );
}

/** What no screen needs to appear, but someone needs as soon as they do something here. */
function fetchRest(): void {
  void fetchStellar();
  // If this fails, opening a request tries again and says so.
  AnswerScreen.fetch().catch(() => {});
  // It tries again the next time.
  renew().catch(() => {});
}
