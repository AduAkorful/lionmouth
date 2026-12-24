import { Component, type ReactNode } from "react";

/** Catches a screen that broke, so there is always a way on. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="page">
        <h1>This screen didn't load</h1>
        <p className="soft">
          Nothing was sent. If Lionmouth was updated while this page was open, loading it again
          fixes this.
        </p>
        <div className="row">
          <button type="button" className="btn" onClick={() => location.reload()}>
            Load it again
          </button>
          <a className="link" href="/vaults">
            Your multisigs
          </a>
        </div>
      </main>
    );
  }
}
