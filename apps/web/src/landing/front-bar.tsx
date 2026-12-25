import { Link, useRoute } from "wouter";

import { Logo } from "../ui/brand.tsx";

/** The top of the pages that anyone can use without a wallet. */
export function FrontBar() {
  const [isHow] = useRoute("/how-it-works");
  return (
    <header className="top-bar front">
      <Link href="/" className="brand push" aria-label="Lionmouth, front page">
        <Logo />
        <span>Lionmouth</span>
      </Link>
      {!isHow && (
        <Link href="/how-it-works" className="link roomy">
          How it works
        </Link>
      )}
      <Link href="/vaults" className="btn slim line">
        Open the app
      </Link>
    </header>
  );
}
