import { StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { ASSETS, isAssetCode, isCode } from "../src/index.js";

describe("ASSETS", () => {
  it("gives each asset a code the vault accepts and a contract of its own", () => {
    expect(ASSETS.map(({ code }) => code)).toEqual(["XLM", "USDC"]);
    expect(ASSETS.every(({ code }) => isCode(code) && isAssetCode(code))).toBe(true);
    expect(ASSETS.every(({ token }) => StrKey.isValidContract(token))).toBe(true);
    expect(new Set(ASSETS.map(({ token }) => token)).size).toBe(ASSETS.length);
  });

  it("knows who issues what a wallet has to accept first", () => {
    const [xlm, usdc] = ASSETS;
    expect(xlm!.issuer).toBeNull();
    expect(StrKey.isValidEd25519PublicKey(usdc!.issuer!)).toBe(true);
  });

  it.each(["", "xlm", "EURC", "toString", "__proto__"])("doesn't know %j", (code) =>
    expect(isAssetCode(code)).toBe(false),
  );
});
