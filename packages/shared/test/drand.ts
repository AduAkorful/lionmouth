import { bls12_381 } from "@noble/curves/bls12-381.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { type ChainClient, mainnetClient, roundTime } from "tlock-js";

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

export type OfflineDrand = ChainClient & { asked: number[] };

/** drand without the network: it knows the chain and one real, published round. */
export function offlineDrand(): OfflineDrand {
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

/** How drand's `bls-unchained-g1-rfc9380` turns a round into a point to sign. */
const DST = "BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_";

/** drand with a key of its own, so it can publish every round, once its time comes on this clock. */
export function pretendDrand(now: () => number): OfflineDrand {
  const { G1, G2 } = bls12_381;
  const secret = BigInt(`0x${"17".repeat(31)}`);
  const info = { ...INFO, public_key: G2.Point.BASE.multiply(secret).toHex(true) };
  const drand = offlineDrand();
  return {
    ...drand,
    chain: () => ({ baseUrl: "", info: async () => info }),
    get: async (round: number) => {
      drand.asked.push(round);
      if (roundTime(info, round) > now() * 1000) throw new Error(`Round ${round} isn't published.`);
      const message = new Uint8Array(8);
      new DataView(message.buffer).setBigUint64(0, BigInt(round));
      const signature = G1.hashToCurve(sha256(message), { DST }).multiply(secret).toBytes(true);
      return {
        round,
        randomness: bytesToHex(sha256(signature)),
        signature: bytesToHex(signature),
      };
    },
  };
}
