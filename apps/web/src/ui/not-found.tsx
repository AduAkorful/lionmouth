import type { ReactNode } from "react";
import { Link } from "wouter";

import { Header } from "./header.tsx";
import { usePage } from "./page.ts";

export function NotFound() {
  return (
    <>
      <Header />
      <Message title="There is nothing at this address">
        Check the link, or go back to your multisigs.
      </Message>
    </>
  );
}

/** A whole screen that says one thing, and offers a way on. */
export function Message({
  title,
  children,
  onRetry,
}: {
  title: string;
  children: ReactNode;
  onRetry?: (() => void) | undefined;
}) {
  const heading = usePage(title);
  return (
    <main className="page">
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <p className="soft">{children}</p>
      <div className="row">
        {onRetry && (
          <button type="button" className="btn" onClick={onRetry}>
            Try again
          </button>
        )}
        <Link className={onRetry ? "link" : "btn"} href="~/vaults">
          Your multisigs
        </Link>
      </div>
    </main>
  );
}
