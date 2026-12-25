import { Link, useRoute } from "wouter";

/** What someone may be looking for on a screen that isn't about one multisig. */
export function PagesNav() {
  const [isList] = useRoute("/vaults");
  return (
    <nav className="pages" aria-label="Lionmouth">
      {!isList && <Link href="/vaults">Your multisigs</Link>}
      <Link href="/how-it-works">How it works</Link>
    </nav>
  );
}
