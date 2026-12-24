import type { VaultView } from "@lionmouth/shared";

import { formatUnits } from "./words.ts";

/** What a vault holds, one number for each currency. */
export function Holdings({ assets }: { assets: VaultView["assets"] }) {
  return assets.map(({ code, balance, decimals }, index) => (
    <div key={code}>
      <span className="num">{balance === null ? "Unknown" : formatUnits(balance, decimals)}</span>
      <span className="soft">{index === 0 ? `${code} in the multisig` : code}</span>
    </div>
  ));
}
