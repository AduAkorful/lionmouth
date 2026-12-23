import { Link } from "wouter";

import { Logo } from "../ui/brand.tsx";

/** The top of the pages that anyone can use without a wallet. */
export const FrontBar = () => (
  <header className="top-bar front">
    <Link href="/" className="brand push" aria-label="Lionmouth">
      <Logo />
      <span>Lionmouth</span>
    </Link>
    <Link href="/vaults" className="btn slim line">
      Open the app
    </Link>
  </header>
);
