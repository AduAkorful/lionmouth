import {
  type Action,
  ASSETS,
  EXAMPLE_POOL,
  type Payment,
  type SetupTerms,
  THEFT,
} from "@lionmouth/shared";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";

export const XLM = ASSETS.find(({ code }) => code === "XLM")!;

/** Everyone in one visitor's story. All of them are new, and their keys are never saved. */
export interface Cast {
  /** In the vault's own order. */
  signers: { name: string; key: Keypair }[];
  acme: string;
  /** Nobody has the key to what is stolen, so it stays where it is. */
  thief: string;
}

export function newCast(): Cast {
  return {
    signers: THEFT.signers.map((name) => ({ name, key: Keypair.random() })),
    acme: Keypair.random().publicKey(),
    thief: Keypair.random().publicKey(),
  };
}

export function termsOf({ signers, acme }: Cast): SetupTerms {
  return {
    name: "Thief demo",
    signers: signers.map(({ name, key }) => ({ name, wallet: key.publicKey() })),
    needed: 2,
    wait: THEFT.wait,
    assets: [XLM.code],
    payees: [{ name: THEFT.payee, wallet: acme }],
    contracts: [{ name: THEFT.contract, address: EXAMPLE_POOL }],
  };
}

const amount = (units: bigint) => nativeToScVal(units, { type: "i128" });
const address = (text: string) => new Address(text).toScVal();

/** Pays someone out of the vault's pool. The pool pays anyone its owner names. */
export const payFromPool = (vault: string, units: bigint, to: string): Action =>
  onPool("withdraw", {
    owner: address(vault),
    token: address(XLM.token),
    amount: amount(units),
    to: address(to),
  });

/** Moves money from the vault into its pool. `named` is how much the signers think that is. */
export const fillPool = (vault: string, units: bigint, named: bigint): Action =>
  onPool("deposit", { owner: address(vault), token: address(XLM.token), amount: amount(units) }, [
    { payee: THEFT.contract, asset: XLM.code, amount: named },
  ]);

function onPool(name: string, values: Record<string, xdr.ScVal>, money: Payment[] = []): Action {
  const args = xdr.ScVal.scvVec(Object.values(values)).toXDR();
  const names = Object.keys(values);
  return {
    tag: "Call",
    values: [{ contract: THEFT.contract, function: name, names, args, money }],
  };
}
