/** Circle's own test USDC: https://developers.circle.com/stablecoins/usdc-contract-addresses */
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

export type AssetCode = "XLM" | "USDC";

export interface KnownAsset {
  code: AssetCode;
  /** The token's contract, which follows from the network, the code and the issuer. */
  token: string;
  /** Who issues it, or null for XLM. A wallet has to accept an issued asset before it can hold it. */
  issuer: string | null;
  decimals: number;
}

/** Stellar fixes this for every asset it issues itself, and their token contracts report the same. */
const DECIMALS = 7;

/**
 * The assets a new vault can hold, on Stellar's test network. Working out a token's contract takes most
 * of Stellar's library, which would keep every page waiting. So they are written down here, and a test
 * works them out again.
 */
export const ASSETS: readonly KnownAsset[] = [
  {
    code: "XLM",
    token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    issuer: null,
    decimals: DECIMALS,
  },
  {
    code: "USDC",
    token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    issuer: USDC_ISSUER,
    decimals: DECIMALS,
  },
];

export function isAssetCode(code: string): code is AssetCode {
  return ASSETS.some((asset) => asset.code === code);
}
