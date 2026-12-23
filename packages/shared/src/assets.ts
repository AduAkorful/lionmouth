import { Asset, Networks } from "@stellar/stellar-sdk";

/** Circle's own test USDC: https://developers.circle.com/stablecoins/usdc-contract-addresses */
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

/** Stellar's own coin needs no issuer, and wallets can hold it without setting anything up. */
const CLASSIC = { XLM: Asset.native(), USDC: new Asset("USDC", USDC_ISSUER) };

export type AssetCode = keyof typeof CLASSIC;

export interface KnownAsset {
  code: AssetCode;
  /** The token's contract. It follows from the network and the issuer, so it is never typed in. */
  token: string;
  /** Who issues it, or null for XLM. A wallet has to accept an issued asset before it can hold it. */
  issuer: string | null;
  decimals: number;
}

/** Stellar fixes this for every asset it issues itself, and their token contracts report the same. */
const DECIMALS = 7;

/** The assets a new vault can hold, on Stellar's test network. */
export const ASSETS: readonly KnownAsset[] = (Object.keys(CLASSIC) as AssetCode[]).map((code) => ({
  code,
  token: CLASSIC[code].contractId(Networks.TESTNET),
  issuer: code === "XLM" ? null : USDC_ISSUER,
  decimals: DECIMALS,
}));

export function isAssetCode(code: string): code is AssetCode {
  return Object.hasOwn(CLASSIC, code);
}
