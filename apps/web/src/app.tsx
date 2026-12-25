import { Suspense, useEffect } from "react";
import { Route, Switch } from "wouter";

import { StageProvider } from "./rings/stage-context.tsx";
import { HowItWorks, Inside, Landing, screenAt, Thief } from "./screens.ts";
import { ErrorBoundary } from "./ui/error-boundary.tsx";

export function App() {
  useEffect(fetchOnApproach, []);
  return (
    <StageProvider>
      <ErrorBoundary>
        <Suspense fallback={<p className="loading">Loading</p>}>
          <Switch>
            <Route path="/" component={Landing} />
            <Route path="/how-it-works" component={HowItWorks} />
            <Route path="/thief/:game?" component={Thief} />
            <Route component={Inside} />
          </Switch>
        </Suspense>
      </ErrorBoundary>
    </StageProvider>
  );
}

/** Someone who points at a link, touches it or tabs to it is about to need the screen behind it. */
function fetchOnApproach(): () => void {
  const stop = new AbortController();
  const approach = ({ target }: Event) => {
    const link = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
    // If this fails, the click tries again and says so.
    if (link?.origin === location.origin)
      screenAt(link.pathname)
        .fetch()
        .catch(() => {});
  };
  for (const event of ["pointerover", "focusin", "touchstart"]) {
    document.addEventListener(event, approach, { passive: true, signal: stop.signal });
  }
  return () => stop.abort();
}
