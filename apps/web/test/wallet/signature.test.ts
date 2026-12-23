import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { readSignature } from "../../src/wallet/signature.ts";

const signature = Keypair.random().signMessage("I approve.");
const base64 = Buffer.from(signature).toString("base64");
const hex = Buffer.from(signature).toString("hex");

describe("reading the signature a wallet returned", () => {
  it.each([
    ["base64", base64],
    ["base64 without padding", base64.replaceAll("=", "")],
    ["base64 with a line break after it", `${base64}\n`],
    ["hex", hex],
    ["hex in capitals", hex.toUpperCase()],
    ["bytes", signature],
    ["a Buffer", Buffer.from(signature)],
  ])("reads %s", (_, answer) => {
    expect(readSignature(answer)).toEqual(Uint8Array.from(signature));
  });

  it.each([
    ["nothing", undefined],
    ["an empty text", ""],
    ["words", "The user signed it!"],
    ["a signature that is cut short", hex.slice(2)],
    ["too many bytes", new Uint8Array(65)],
    ["an object", { signature: base64 }],
  ])("refuses %s", (_, answer) => {
    expect(readSignature(answer)).toBeNull();
  });
});
