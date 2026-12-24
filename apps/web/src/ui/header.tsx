import type { ReactNode } from "react";
import { Link } from "wouter";

import { AccountButton } from "../account/account-button.tsx";
import { Logo } from "./brand.tsx";

/** The top of every screen behind the front page. A vault puts its own menu in the middle. */
export function Header({ children, colour }: { children?: ReactNode; colour?: string }) {
  return (
    <TopBar>
      {children ?? <span className="push" />}
      <AccountButton colour={colour} />
    </TopBar>
  );
}

/** The part of it that is the same for everyone. */
export const TopBar = ({ children }: { children?: ReactNode }) => (
  <header className="top-bar">
    <Link href="~/vaults" className="brand" aria-label="Lionmouth, your multisigs">
      <Logo />
      <span>Lionmouth</span>
    </Link>
    <span className="badge quiet">Test money only</span>
    {children}
  </header>
);
