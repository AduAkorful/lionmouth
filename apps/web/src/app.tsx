import { lazy, Suspense } from "react";
import { Route } from "wouter";

import { StageProvider } from "./rings/stage-context.tsx";
import { ErrorBoundary } from "./ui/error-boundary.tsx";

// Wallets, encryption and Stellar's library are large, and the front page needs none of them.
const Landing = lazy(() => import("./landing/landing.tsx").then((m) => ({ default: m.Landing })));

export function App() {
  return (
    <StageProvider>
      <ErrorBoundary>
        <Suspense fallback={<p className="loading">Loading</p>}>
          <Route path="/" component={Landing} />
        </Suspense>
      </ErrorBoundary>
    </StageProvider>
  );
}
