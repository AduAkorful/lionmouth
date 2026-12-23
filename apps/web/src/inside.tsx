import { QueryClientProvider } from "@tanstack/react-query";
import { Route, Switch } from "wouter";

import { AccountProvider } from "./account/account-context.tsx";
import { queries } from "./data/queries.ts";
import { JoinScreen } from "./setup/join-screen.tsx";
import { NewVaultScreen } from "./setup/new-vault-screen.tsx";
import { NotFound } from "./ui/not-found.tsx";
import { VaultFrame } from "./vault/vault-frame.tsx";
import { VaultsScreen } from "./vaults/vaults-screen.tsx";

/** Everything behind the front page. */
export function Inside() {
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
