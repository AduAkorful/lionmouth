import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { find } from "../../src/wallet/extensions.ts";
import { openPage } from "./browser.ts";
import { sign, unsigned } from "./transaction.ts";

const ama = Keypair.random();
const kofi = Keypair.random();
const SENTENCE = "I approve payment 17 from Studio money.";
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

/** Stands in for the kit's Varial. Each test changes the part it is about. */
const working = () => ({
  isAvailable: async () => true,
  getAddress: async () => ({ address: ama.publicKey() }),
  getNetwork: async (): Promise<unknown> => ({ networkPassphrase: Networks.TESTNET }),
  signMessage: async (text: string, _options: object): Promise<object> => ({
    signedMessage: base64(ama.signMessage(text)),
    signerAddress: ama.publicKey(),
  }),
  signTransaction: async (xdr: string, _options: object): Promise<object> => ({
    signedTxXdr: sign(xdr, ama),
  }),
});
let varial = working();

vi.mock("@creit.tech/stellar-wallets-kit/modules/varial", () => ({
  VarialModule: class {
    productIcon = "https://example.test/varial.png";
    constructor() {
      Object.assign(this, varial);
    }
  },
}));

// Node can't load the code that LOBSTR wrote for this, though browsers get it through Vite.
vi.mock("@creit.tech/stellar-wallets-kit/modules/lobstr", () => ({
  LobstrModule: class {
    productIcon = "https://example.test/lobstr.png";
    isAvailable = async () => "lobstr" in window;
  },
}));

beforeEach(() => {
  varial = working();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the list of wallets", () => {
  it("puts the ones in this browser first and links to the rest", async () => {
    varial.isAvailable = async () => false;
    const { listWallets } = await openPage({}, { xBullSDK: {} });
    const wallets = await listWallets();

    expect(wallets.map(({ id, installed }) => [id, installed])).toEqual([
      ["xbull", true],
      ["varial", false],
      ["onekey", false],
      ["scopuly", false],
    ]);
    for (const { installUrl } of wallets) expect(installUrl).toMatch(/^https:/);
  });

  it("shows any other wallet to someone who has it, and to nobody else", async () => {
    varial.isAvailable = async () => false;
    const { listWallets, connect } = await openPage(
      {},
      { hanaWallet: { stellar: {} }, lobstr: {}, bitkeep: {}, rabet: {} },
    );
    const wallets = await listWallets();
    expect(wallets.map(({ id, installed, lacks }) => [id, installed, lacks])).toEqual([
      ["lobstr", true, null],
      ["hana", true, null],
      ["varial", false, null],
      ["xbull", false, null],
      ["onekey", false, null],
      ["scopuly", false, null],
      // It is there, but it can't sign what every answer needs.
      ["rabet", true, "Can't sign text"],
    ]);
    await expect(connect("rabet")).rejects.toMatchObject({ code: "failed" });
  });

  it("checks what a wallet we know little about signs", async () => {
    const signs = { text: "I approve payment 18 from Studio money." };
    const { connect } = await openPage(
      {},
      {
        hanaWallet: {
          stellar: {
            getPublicKey: async () => ama.publicKey(),
            signMessage: async () => base64(ama.signMessage(signs.text)),
          },
        },
      },
    );
    const wallet = await connect("hana");
    await expect(wallet.signMessage(SENTENCE)).rejects.toMatchObject({ code: "wrong-signature" });
    signs.text = SENTENCE;
    expect(ama.verifyMessage(SENTENCE, await wallet.signMessage(SENTENCE))).toBe(true);
  });

  it("doesn't wait for a wallet that is slow to say that it isn't here", async () => {
    const answers: ((there: boolean) => void)[] = [];
    varial.isAvailable = () => new Promise<boolean>((resolve) => answers.push(resolve));
    const { listWallets } = await openPage({}, { xBullSDK: {} });
    const everything = listWallets();
    const quick = await listWallets(10);
    expect(quick.map(({ id, installed }) => [id, installed])).toContainEqual(["varial", false]);
    expect(quick[0]).toMatchObject({ id: "xbull", installed: true });
    for (const answer of answers) answer(true);
    expect((await everything)[0]).toMatchObject({ id: "varial", installed: true });
  });

  it("doesn't take the kit's word for it that xBull is there", async () => {
    const { listWallets } = await openPage();
    expect((await listWallets()).find(({ id }) => id === "xbull")?.installed).toBe(false);
  });

  it("still opens when a wallet's own check breaks", async () => {
    varial.isAvailable = () => Promise.reject(new Error("broken"));
    const { listWallets } = await openPage();
    expect(await listWallets()).toHaveLength(4);
  });
});

describe("connecting", () => {
  it("remembers the wallet for the next visit, and asks the extension nothing then", async () => {
    const first = await openPage();
    const wallet = await first.connect("varial");
    expect(wallet).toMatchObject({ kind: "varial", label: "Varial", address: ama.publicKey() });
    // Only of Varial's own code do we know that it signs the same words in the same way each time.
    expect(wallet.isSteady).toBe(true);
    for (const id of ["xbull", "onekey", "scopuly", "lobstr", "hana"]) {
      expect(find(id, ama.publicKey())!.isSteady).toBe(false);
    }
    expect(first.current()).toBe(wallet);

    varial.getAddress = vi.fn(varial.getAddress);
    varial.isAvailable = vi.fn(varial.isAvailable);
    const next = await openPage(first);
    expect(next.current()).toMatchObject({ kind: "varial", address: ama.publicKey() });
    expect(next.current()).toBe(next.current());
    expect(varial.getAddress).not.toHaveBeenCalled();
    expect(varial.isAvailable).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<typeof varial>, object]>([
    [
      "isn't there",
      { isAvailable: async () => false },
      { code: "not-installed", message: expect.stringContaining("Install it") },
    ],
    [
      "is on the main network",
      { getNetwork: async () => ({ networkPassphrase: Networks.PUBLIC }) },
      { code: "wrong-network", message: expect.stringContaining("pick Test Net") },
    ],
    [
      "is locked",
      { getAddress: () => Promise.reject({ code: -1, message: "The wallet is locked." }) },
      { code: "failed", message: "Varial is locked. Unlock it, then try again." },
    ],
    [
      "shares something that can't sign",
      { getAddress: async () => ({ address: StrKey.encodeContract(new Uint8Array(32)) }) },
      { code: "failed", message: expect.stringContaining("Pick another account") },
    ],
  ])("explains it when the wallet %s", async (_, change, problem) => {
    Object.assign(varial, change);
    const { connect, current, WalletError } = await openPage();
    const error = await connect("varial").catch((error: unknown) => error);
    expect(error).toBeInstanceOf(WalletError);
    expect(error).toMatchObject(problem);
    expect(current()).toBeNull();
  });

  it.each([
    [{ code: -4, message: "The user rejected this request." }],
    [{ code: 4001, message: "Error" }],
    [{ code: -1, message: "Connection denied" }],
    [new Error("Sign request denied")],
  ])("knows that %o means the person said no", async (refusal) => {
    varial.getAddress = () => Promise.reject(refusal);
    const { connect } = await openPage();
    await expect(connect("varial")).rejects.toMatchObject({ code: "declined" });
  });

  it("works with a wallet that won't say which network it is on", async () => {
    varial.getNetwork = () => Promise.reject({ code: -3, message: "Not supported" });
    const { connect } = await openPage();
    await expect(connect("varial")).resolves.toMatchObject({ address: ama.publicKey() });
  });
});

describe("signing with an extension", () => {
  const connected = async () => (await openPage()).connect("varial");

  it("returns the signature, and names the account and the test network", async () => {
    varial.signMessage = vi.fn(varial.signMessage);
    const signature = await (await connected()).signMessage(SENTENCE);
    expect(ama.verifyMessage(SENTENCE, signature)).toBe(true);
    expect(varial.signMessage).toHaveBeenCalledWith(SENTENCE, {
      address: ama.publicKey(),
      networkPassphrase: Networks.TESTNET,
    });
  });

  it.each<[string, () => object]>([
    ["other words", () => ({ signedMessage: base64(ama.signMessage("Something else")) })],
    ["another key", () => ({ signedMessage: base64(kofi.signMessage(SENTENCE)) })],
    [
      "the bare words, without SEP-53",
      () => ({ signedMessage: base64(ama.sign(Buffer.from(SENTENCE))) }),
    ],
    ["nothing readable", () => ({ signedMessage: "signed" })],
    ["nothing at all", () => ({})],
  ])("refuses a signature over %s", async (_, answer) => {
    const wallet = await connected();
    varial.signMessage = async () => answer();
    await expect(wallet.signMessage(SENTENCE)).rejects.toMatchObject({ code: "wrong-signature" });
  });

  it("says so if the wallet says it signed with another account", async () => {
    const wallet = await connected();
    varial.signMessage = async (text) => ({
      signedMessage: base64(kofi.signMessage(text)),
      signerAddress: kofi.publicKey(),
    });
    await expect(wallet.signMessage(SENTENCE)).rejects.toMatchObject({ code: "wrong-account" });
  });

  it.each<[string, Partial<typeof varial>]>([
    ["wrong-account", { getAddress: async () => ({ address: kofi.publicKey() }) }],
    ["wrong-network", { getNetwork: async () => ({ networkPassphrase: Networks.PUBLIC }) }],
    ["not-installed", { isAvailable: async () => false }],
  ])("notices a change since connecting before it asks: %s", async (code, change) => {
    const wallet = await connected();
    varial.signMessage = vi.fn(varial.signMessage);
    Object.assign(varial, change);
    await expect(wallet.signMessage(SENTENCE)).rejects.toMatchObject({ code });
    expect(varial.signMessage).not.toHaveBeenCalled();
  });

  it("returns a signed transaction", async () => {
    const wallet = await connected();
    const xdr = unsigned(ama);
    expect(await wallet.signTransaction(xdr)).toBe(sign(xdr, ama));
  });

  it.each<[string, string, (xdr: string) => unknown]>([
    ["changed", "wrong-signature", () => sign(unsigned(ama, "9000"), ama)],
    ["signed by another key", "wrong-signature", (xdr) => sign(xdr, kofi)],
    ["not signed", "wrong-signature", (xdr) => xdr],
    ["not a transaction", "wrong-signature", () => "signed"],
    ["missing", "wrong-signature", () => undefined],
    ["signed for the main network", "wrong-network", (xdr) => sign(xdr, ama, Networks.PUBLIC)],
  ])("refuses a transaction that is %s", async (_, code, answer) => {
    const wallet = await connected();
    varial.signTransaction = async (xdr) => ({ signedTxXdr: answer(xdr) });
    await expect(wallet.signTransaction(unsigned(ama))).rejects.toMatchObject({ code });
  });
});
