import type { ReactNode } from "react";
import { Link } from "wouter";

import { AccountButton } from "../account/account-button.tsx";
import { Logo } from "./brand.tsx";

/** The top of every screen behind the front page. A vault puts its own menu in the middle. */
export function Header({ children, colour }: { children?: ReactNode; colour?: string }) {
  return (
    <header className="top-bar">
      <Link href="~/vaults" className="brand" aria-label="Lionmouth, your vaults">
        <Logo />
        <span>Lionmouth</span>
      </Link>
      <span className="badge quiet">Test money only</span>
      {children ?? <span className="push" />}
      <AccountButton colour={colour} />
    </header>
  );
}
