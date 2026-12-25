import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import type { ActionView } from "../src/api.js";
import {
  billFor,
  DRILL_LIMIT,
  falseBillAmount,
  hasPassed,
  isDrill,
  verdictOf,
} from "../src/drill.js";

const vault = StrKey.encodeContract(new Uint8Array(32).fill(7));
const wallets = Array.from({ length: 15 }, () => Keypair.random().publicKey());
const payees = ["Acme", "Adom Print", "Volta Power"].map((name) => ({
  name,
  wallet: Keypair.random().publicKey(),
}));
const signed = (amount: bigint, payee = "Acme"): ActionView => ({
  kind: "pay",
  payee,
  asset: "XLM",
  amount: String(amount),
});
/** Every signer's bill, in this many drills. */
const drills = (count: number) =>
  Array.from({ length: count }, (_, question) =>
    wallets.map((wallet, index) => {
      const seat = { vault, question, wallet };
      return { seat, index, bill: billFor(seat, index, payees) };
    }),
  );

describe("a fire drill", () => {
  it("is known by its name, and by nothing that only looks like it", () => {
    expect(isDrill({ label: "Fire drill" })).toBe(true);
    for (const label of ["fire drill", "Fire drill 2", "Invoice 7"]) {
      expect(isDrill({ label })).toBe(false);
    }
  });

  it("never has two right answers that match, so it can't pay anyone", () => {
    for (const seats of drills(500)) {
      const answers = seats.flatMap(({ bill, index }) => [bill.amount, falseBillAmount(index)]);
      expect(new Set(answers).size).toBe(30);
      expect(answers.every((amount) => amount > 0n && amount < DRILL_LIMIT)).toBe(true);
    }
  });

  it("gives about half of the signers a false bill, and not the same ones each time", () => {
    const bills = drills(400).flat();
    const share = bills.filter(({ bill }) => bill.isFalse).length / bills.length;
    expect(share).toBeGreaterThan(0.45);
    expect(share).toBeLessThan(0.55);
    for (const wallet of wallets) {
      const theirs = bills.filter(({ seat }) => seat.wallet === wallet);
      expect(new Set(theirs.map(({ bill }) => bill.isFalse)).size).toBe(2);
      expect(new Set(theirs.map(({ bill }) => bill.payee)).size).toBe(payees.length);
    }
  });

  it("puts the payee's own account on a real bill, and a look-alike on a false one", () => {
    for (const { bill } of drills(200).flat()) {
      const { wallet } = payees.find(({ name }) => name === bill.payee)!;
      expect(bill.account === wallet).toBe(!bill.isFalse);
      if (!bill.isFalse) continue;
      expect(bill.account).toMatch(/^G[A-Z2-7]{55}$/);
      expect([bill.account.slice(0, 4), bill.account.slice(-4)]).toEqual([
        wallet.slice(0, 4),
        wallet.slice(-4),
      ]);
    }
  });

  it("makes the same bill every time, and another one for each drill and signer", () => {
    const seat = { vault, question: 4, wallet: wallets[0]! };
    expect(billFor(seat, 0, payees)).toEqual(billFor({ ...seat }, 0, payees));
    const others = [
      { ...seat, question: 5 },
      { ...seat, wallet: wallets[1]! },
      { ...seat, vault: StrKey.encodeContract(new Uint8Array(32).fill(8)) },
    ];
    for (const other of others) {
      expect(billFor(other, 0, payees)).not.toEqual(billFor(seat, 0, payees));
    }
  });

  it("knows from the answer alone what each signer did", () => {
    const bills = drills(20).flat();
    for (const { seat, index, bill } of bills) {
      const saidReal = verdictOf(seat, signed(bill.amount, bill.payee));
      const saidFalse = verdictOf(seat, signed(falseBillAmount(index), bill.payee));
      expect([saidReal, saidFalse]).toEqual(
        bill.isFalse ? ["fooled", "spotted"] : ["paid", "mistrusted"],
      );
      expect([hasPassed(saidReal), hasPassed(saidFalse)]).toEqual([!bill.isFalse, bill.isFalse]);
    }
  });

  it("takes an amount that isn't on the bill, or another kind of answer, for a mistake", () => {
    const seat = { vault, question: 1, wallet: wallets[2]! };
    const { amount, payee } = billFor(seat, 2, payees);
    for (const other of [16n, 31n, amount + 16n, amount * 10n, 25_000_000n]) {
      expect(verdictOf(seat, signed(other, payee))).toBe("wrong");
    }
    const change: ActionView = { kind: "change", change: "remove-payee", name: payee };
    expect(verdictOf(seat, change)).toBe("wrong");
    expect(hasPassed("wrong")).toBe(false);
  });

  // The bills aren't stored, so another rule would turn the results of earlier drills around.
  it("still makes the bills it always made", () => {
    const wallet = StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(1));
    const acme = [{ name: "Acme", wallet: StrKey.encodeEd25519PublicKey(new Uint8Array(32)) }];
    const bills = [1, 2, 3].map((question) => billFor({ vault, question, wallet }, 1, acme));
    expect(bills.map(({ amount, isFalse, account }) => [amount, isFalse, account]))
      .toMatchInlineSnapshot(`
      [
        [
          2193n,
          true,
          "GAAA5YXOPWDIWE7C2SQXGL7BXANB5XRV6Z7TTEACNEMNRCJH5EQOAWHF",
        ],
        [
          5041n,
          false,
          "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        ],
        [
          8849n,
          true,
          "GAAAF3HSEV3QUDGUFVPYUV4VIRDG4NEQ3FYIFX6N5PXSMXM5543UAWHF",
        ],
      ]
    `);
  });
});
