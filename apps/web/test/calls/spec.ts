/** Describes a made-up contract that takes every kind of value there is. */
import { contract, xdr } from "@stellar/stellar-sdk";

const T = xdr.ScSpecTypeDef;
export type Type = xdr.ScSpecTypeDef;

export const own = (name: string): Type =>
  T.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: name as never }));
export const list = (elementType: Type): Type =>
  T.scSpecTypeVec(new xdr.ScSpecTypeVec({ elementType }));
export const maybe = (valueType: Type): Type =>
  T.scSpecTypeOption(new xdr.ScSpecTypeOption({ valueType }));
export const map = (keyType: Type, valueType: Type): Type =>
  T.scSpecTypeMap(new xdr.ScSpecTypeMap({ keyType, valueType }));
export const tuple = (...valueTypes: Type[]): Type =>
  T.scSpecTypeTuple(new xdr.ScSpecTypeTuple({ valueTypes }));
export const bytes = (n: number): Type => T.scSpecTypeBytesN(new xdr.ScSpecTypeBytesN({ n }));

export const makeFunction = (name: string, inputs: Record<string, Type>, doc = "") =>
  xdr.ScSpecEntry.scSpecEntryFunctionV0(
    new xdr.ScSpecFunctionV0({
      doc: doc as never,
      name: name as never,
      inputs: Object.entries(inputs).map(
        ([name, type]) =>
          new xdr.ScSpecFunctionInputV0({ doc: "" as never, name: name as never, type }),
      ),
      outputs: [],
    }),
  );

export const makeStruct = (name: string, fields: Record<string, Type>) =>
  xdr.ScSpecEntry.scSpecEntryUdtStructV0(
    new xdr.ScSpecUdtStructV0({
      doc: "" as never,
      lib: "" as never,
      name: name as never,
      fields: Object.entries(fields).map(
        ([name, type]) =>
          new xdr.ScSpecUdtStructFieldV0({ doc: "" as never, name: name as never, type }),
      ),
    }),
  );

export const makeChoice = (name: string, cases: Record<string, number>) =>
  xdr.ScSpecEntry.scSpecEntryUdtEnumV0(
    new xdr.ScSpecUdtEnumV0({
      doc: "" as never,
      lib: "" as never,
      name: name as never,
      cases: Object.entries(cases).map(
        ([name, value]) =>
          new xdr.ScSpecUdtEnumCaseV0({ doc: "" as never, name: name as never, value }),
      ),
    }),
  );

export const makeVariant = (name: string, cases: Record<string, Type[]>) =>
  xdr.ScSpecEntry.scSpecEntryUdtUnionV0(
    new xdr.ScSpecUdtUnionV0({
      doc: "" as never,
      lib: "" as never,
      name: name as never,
      cases: Object.entries(cases).map(([name, type]) =>
        type.length > 0
          ? xdr.ScSpecUdtUnionCaseV0.scSpecUdtUnionCaseTupleV0(
              new xdr.ScSpecUdtUnionCaseTupleV0({ doc: "" as never, name: name as never, type }),
            )
          : xdr.ScSpecUdtUnionCaseV0.scSpecUdtUnionCaseVoidV0(
              new xdr.ScSpecUdtUnionCaseVoidV0({ doc: "" as never, name: name as never }),
            ),
      ),
    }),
  );

export const specOf = (...entries: xdr.ScSpecEntry[]) => new contract.Spec(entries);
