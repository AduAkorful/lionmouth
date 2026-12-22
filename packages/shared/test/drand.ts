import { mainnetClient } from "tlock-js";

import type { DrandClient } from "../src/index.js";

/** Round 1,000 of drand's public network, and the only one these tests can read. */
export const PUBLISHED = {
  round: 1000,
  randomness: "fe290beca10872ef2fb164d2aa4442de4566183ec51c56ff3cd603d930e54fdd",
  signature:
    "b44679b9a59af2ec876b1a6b1ad52ea9b1615fc3982b19576350f93447cb1125e342b73a8dd2bacbe47e4b6b63ed5e39",
};

const INFO = {
  public_key:
    "83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a",
  period: 3,
  genesis_time: 1692803367,
  hash: "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
  groupHash: "f477d5c89f21a17c863a7f937c6a6d15859414d2be09cd448d4279af331c5d3e",
  schemeID: "bls-unchained-g1-rfc9380",
  metadata: { beaconID: "quicknet" },
};

/** The moment round 1,000 was published. */
export const PUBLISHED_AT = INFO.genesis_time + (PUBLISHED.round - 1) * INFO.period;

/** drand without the network: it knows the chain and one real, published round. */
export function offlineDrand(): DrandClient & { asked: number[] } {
  const asked: number[] = [];
  const real = mainnetClient();
  return {
    asked,
    options: real.options,
    chain: () => ({ baseUrl: "", info: async () => INFO }),
    latest: async () => PUBLISHED,
    get: async (round: number) => {
      asked.push(round);
      if (round !== PUBLISHED.round) throw new Error(`Round ${round} isn't published.`);
      return PUBLISHED;
    },
  };
}
