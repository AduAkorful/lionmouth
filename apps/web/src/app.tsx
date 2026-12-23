import { lazy, Suspense } from "react";
import { Route, Switch } from "wouter";

import { StageProvider } from "./rings/stage-context.tsx";
import { ErrorBoundary } from "./ui/error-boundary.tsx";

// Wallets, encryption and Stellar's library are large, and the front page needs none of them.
const Landing = lazy(() => import("./landing/landing.tsx").then((m) => ({ default: m.Landing })));
const Thief = lazy(() => import("./thief/thief.tsx").then((m) => ({ default: m.Thief })));
const Inside = lazy(() => import("./inside.tsx").then((m) => ({ default: m.Inside })));

export function App() {
  return (
    <StageProvider>
      <ErrorBoundary>
        <Suspense fallback={<p className="loading">Loading</p>}>
          <Switch>
            <Route path="/" component={Landing} />
            <Route path="/thief/:game?" component={Thief} />
            <Route component={Inside} />
          </Switch>
        </Suspense>
      </ErrorBoundary>
    </StageProvider>
  );
}
