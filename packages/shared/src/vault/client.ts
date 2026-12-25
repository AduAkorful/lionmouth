import {
  Error,
  Status,
  Answer,
  Signature,
  Payee,
  Seal,
  Question,
  Settings,
  Signer,
  Rules,
  NewAsset,
  Contract2,
  ContractEvent,
} from "./types.js";
import {
  Result,
  Spec,
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  ExternalExecutableRef,
} from "@stellar/stellar-sdk/contract";
import { Address, xdr } from "@stellar/stellar-sdk";

export interface Client {
  /**
   * Opens a question, such as "Invoice 1042", and returns its number. The label never says what
   * to do, so there is nothing for the other signers to wave through.
   */
  ask(
    args: { signer: string | Address; label: string; opens_at: bigint },
    options?: MethodOptions,
  ): Promise<AssembledTransaction<Result<number, Error>>>;
  /**
   * Does what was waiting, if its wait is over and nobody has stopped it.
   */
  run(
    args: { question: number },
    options?: MethodOptions,
  ): Promise<AssembledTransaction<Result<Status, Error>>>;
  /**
   * Opens the answers once their time has come, and does what they say if they match.
   */
  open(
    args: { question: number; answers: Array<Answer> },
    options?: MethodOptions,
  ): Promise<AssembledTransaction<Result<Status, Error>>>;
  /**
   * Stores a signer's sealed answer. Each signer has one, and it can't be changed.
   *
   * The signature shows what the signer read, and the authorisation shows that they meant it for
   * this question. The vault can't read a sealed hash, so without the second, anyone could hand
   * in something else the signer once signed and use up their only answer.
   */
  seal(
    args: {
      question: number;
      signer: string | Address;
      hash: Uint8Array;
      signature: Signature;
      locked: Uint8Array;
    },
    options?: MethodOptions,
  ): Promise<AssembledTransaction<Result<null, Error>>>;
  /**
   * Ends a question for good, so nothing can come of it. Any one signer can do this while its
   * decision waits, or once it has gone ten minutes without being settled. A change
   * that takes away a signer's place is different: whoever stops one can't stop another that is
   * asked for in the 30 days after.
   */
  stop(
    args: { signer: string | Address; question: number },
    options?: MethodOptions,
  ): Promise<AssembledTransaction<Result<null, Error>>>;
  /**
   * The address a name stood for before its payee or contract was removed. No other address can have
   * that name.
   */
  former(
    args: { name: string },
    options?: MethodOptions,
  ): Promise<AssembledTransaction<string | null>>;
  /**
   * The number of the newest question. Questions are numbered from 1.
   */
  latest(options?: MethodOptions): Promise<AssembledTransaction<number>>;
  payees(options?: MethodOptions): Promise<AssembledTransaction<Array<Payee>>>;
  /**
   * A signer's sealed answer, if they have given one and it hasn't expired.
   */
  sealed(
    args: { question: number; signer: string | Address },
    options?: MethodOptions,
  ): Promise<AssembledTransaction<Seal | null>>;
  /**
   * The release this vault runs, so anyone can compare it with the published source.
   */
  version(options?: MethodOptions): Promise<AssembledTransaction<string>>;
  question(
    args: { question: number },
    options?: MethodOptions,
  ): Promise<AssembledTransaction<Result<Question, Error>>>;
  settings(options?: MethodOptions): Promise<AssembledTransaction<Settings>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec([
        "AAAAAAAAAJ1PcGVucyBhIHF1ZXN0aW9uLCBzdWNoIGFzICJJbnZvaWNlIDEwNDIiLCBhbmQgcmV0dXJucyBpdHMgbnVtYmVyLiBUaGUgbGFiZWwgbmV2ZXIgc2F5cyB3aGF0CnRvIGRvLCBzbyB0aGVyZSBpcyBub3RoaW5nIGZvciB0aGUgb3RoZXIgc2lnbmVycyB0byB3YXZlIHRocm91Z2guAAAAAAAAA2FzawAAAAADAAAAAAAAAAZzaWduZXIAAAAAABMAAAAAAAAABWxhYmVsAAAAAAAAEAAAAAAAAAAIb3BlbnNfYXQAAAAGAAAAAQAAA+kAAAAEAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAEVEb2VzIHdoYXQgd2FzIHdhaXRpbmcsIGlmIGl0cyB3YWl0IGlzIG92ZXIgYW5kIG5vYm9keSBoYXMgc3RvcHBlZCBpdC4AAAAAAAADcnVuAAAAAAEAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAPpAAAH0AAAAAZTdGF0dXMAAAAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAFFPcGVucyB0aGUgYW5zd2VycyBvbmNlIHRoZWlyIHRpbWUgaGFzIGNvbWUsIGFuZCBkb2VzIHdoYXQgdGhleSBzYXkgaWYgdGhleSBtYXRjaC4AAAAAAAAEb3BlbgAAAAIAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAAAAAAHYW5zd2VycwAAAAPqAAAH0AAAAAZBbnN3ZXIAAAAAAAEAAAPpAAAH0AAAAAZTdGF0dXMAAAAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAU9TdG9yZXMgYSBzaWduZXIncyBzZWFsZWQgYW5zd2VyLiBFYWNoIHNpZ25lciBoYXMgb25lLCBhbmQgaXQgY2FuJ3QgYmUgY2hhbmdlZC4KClRoZSBzaWduYXR1cmUgc2hvd3Mgd2hhdCB0aGUgc2lnbmVyIHJlYWQsIGFuZCB0aGUgYXV0aG9yaXNhdGlvbiBzaG93cyB0aGF0IHRoZXkgbWVhbnQgaXQgZm9yCnRoaXMgcXVlc3Rpb24uIFRoZSB2YXVsdCBjYW4ndCByZWFkIGEgc2VhbGVkIGhhc2gsIHNvIHdpdGhvdXQgdGhlIHNlY29uZCwgYW55b25lIGNvdWxkIGhhbmQKaW4gc29tZXRoaW5nIGVsc2UgdGhlIHNpZ25lciBvbmNlIHNpZ25lZCBhbmQgdXNlIHVwIHRoZWlyIG9ubHkgYW5zd2VyLgAAAAAEc2VhbAAAAAUAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAAAAAAGc2lnbmVyAAAAAAATAAAAAAAAAARoYXNoAAAD7gAAACAAAAAAAAAACXNpZ25hdHVyZQAAAAAAB9AAAAAJU2lnbmF0dXJlAAAAAAAAAAAAAAZsb2NrZWQAAAAAAA4AAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAASVFbmRzIGEgcXVlc3Rpb24gZm9yIGdvb2QsIHNvIG5vdGhpbmcgY2FuIGNvbWUgb2YgaXQuIEFueSBvbmUgc2lnbmVyIGNhbiBkbyB0aGlzIHdoaWxlIGl0cwpkZWNpc2lvbiB3YWl0cywgb3Igb25jZSBpdCBoYXMgZ29uZSB0ZW4gbWludXRlcyB3aXRob3V0IGJlaW5nIHNldHRsZWQuIEEgY2hhbmdlCnRoYXQgdGFrZXMgYXdheSBhIHNpZ25lcidzIHBsYWNlIGlzIGRpZmZlcmVudDogd2hvZXZlciBzdG9wcyBvbmUgY2FuJ3Qgc3RvcCBhbm90aGVyIHRoYXQgaXMKYXNrZWQgZm9yIGluIHRoZSAzMCBkYXlzIGFmdGVyLgAAAAAAAARzdG9wAAAAAgAAAAAAAAAGc2lnbmVyAAAAAAATAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAGtUaGUgYWRkcmVzcyBhIG5hbWUgc3Rvb2QgZm9yIGJlZm9yZSBpdHMgcGF5ZWUgb3IgY29udHJhY3Qgd2FzIHJlbW92ZWQuIE5vIG90aGVyIGFkZHJlc3MgY2FuIGhhdmUKdGhhdCBuYW1lLgAAAAAGZm9ybWVyAAAAAAABAAAAAAAAAARuYW1lAAAAEAAAAAEAAAPoAAAAEw==",
        "AAAAAAAAAEFUaGUgbnVtYmVyIG9mIHRoZSBuZXdlc3QgcXVlc3Rpb24uIFF1ZXN0aW9ucyBhcmUgbnVtYmVyZWQgZnJvbSAxLgAAAAAAAAZsYXRlc3QAAAAAAAAAAAABAAAABA==",
        "AAAAAAAAAAAAAAAGcGF5ZWVzAAAAAAAAAAAAAQAAA+oAAAfQAAAABVBheWVlAAAA",
        "AAAAAAAAAEdBIHNpZ25lcidzIHNlYWxlZCBhbnN3ZXIsIGlmIHRoZXkgaGF2ZSBnaXZlbiBvbmUgYW5kIGl0IGhhc24ndCBleHBpcmVkLgAAAAAGc2VhbGVkAAAAAAACAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAEAAAPoAAAH0AAAAARTZWFs",
        "AAAAAAAAAFBUaGUgcmVsZWFzZSB0aGlzIHZhdWx0IHJ1bnMsIHNvIGFueW9uZSBjYW4gY29tcGFyZSBpdCB3aXRoIHRoZSBwdWJsaXNoZWQgc291cmNlLgAAAAd2ZXJzaW9uAAAAAAAAAAABAAAAEA==",
        "AAAAAAAAAAAAAAAIcXVlc3Rpb24AAAABAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAABAAAD6QAAB9AAAAAIUXVlc3Rpb24AAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAAAAAAAIc2V0dGluZ3MAAAAAAAAAAQAAB9AAAAAIU2V0dGluZ3M=",
        "AAAAAAAAAZxDcmVhdGVzIGEgdmF1bHQuIFdob2V2ZXIgY3JlYXRlcyBpdCBnZXRzIG5vIHNwZWNpYWwgcmlnaHRzIG92ZXIgaXQuIEZyb20gdGhlbiBvbiBvbmx5IGl0cwpzaWduZXJzIGNhbiBjaGFuZ2Ugd2hvIHRoZXkgYXJlIGFuZCB3aGF0IGl0IGNhbiBwYXkgYW5kIGNhbGwsIGFuZCBub2JvZHkgY2FuIGNoYW5nZSBpdHMgbmFtZSwKaXRzIHdhaXQgb3IgaXRzIGFzc2V0cy4KCkl0IGNhbiBzdGFydCB3aXRoIG5vYm9keSB0byBwYXkgYW5kIG5vdGhpbmcgdG8gY2FsbC4gVGhlbiBubyBtb25leSBjYW4gbGVhdmUgdW50aWwgdGhlIHNpZ25lcnMKaGF2ZSBhZ3JlZWQgb24gd2hlcmUgaXQgbWF5IGdvLgoKVGhlIHNpZ25lcnMgc2hvdWxkIGNoZWNrIGV2ZXJ5IGFkZHJlc3MgZ2l2ZW4gaGVyZSBiZWZvcmUgYW55IG1vbmV5IGdvZXMgaW4uAAAADV9fY29uc3RydWN0b3IAAAAAAAAGAAAAAAAAAARuYW1lAAAAEAAAAAAAAAAHc2lnbmVycwAAAAPqAAAH0AAAAAZTaWduZXIAAAAAAAAAAAAFcnVsZXMAAAAAAAfQAAAABVJ1bGVzAAAAAAAAAAAAAAZhc3NldHMAAAAAA+oAAAfQAAAACE5ld0Fzc2V0AAAAAAAAAAZwYXllZXMAAAAAA+oAAAfQAAAABVBheWVlAAAAAAAAAAAAAAljb250cmFjdHMAAAAAAAPqAAAH0AAAAAlDb250cmFjdDIAAAAAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAgAAALBXaGF0IGEgc2lnbmVyJ3Mgc2VudGVuY2VzIGFyZSBjaGVja2VkIHdpdGguIEl0IGlzIGdpdmVuIHNlcGFyYXRlbHkgZnJvbSB0aGVpciB3YWxsZXQsIGJlY2F1c2UgYW4KYWNjb3VudCdzIG93biBrZXkgY2FuIGJlIHN3aXRjaGVkIG9mZiwgc28gaXQgY2FuJ3QgYmUgYXNzdW1lZCBmcm9tIHRoZSBhZGRyZXNzLgAAAAAAAAADS2V5AAAAAAIAAAABAAAAKFRoZSBraW5kIG9mIGtleSBTdGVsbGFyJ3MgYWNjb3VudHMgaGF2ZS4AAAAHRWQyNTUxOQAAAAABAAAD7gAAACAAAAABAAAA7FRoZSBzYW1lLCBhbmQgYSBxdWFudHVtLXNhZmUga2V5LCB3aGljaCBpcyBNTC1EU0EtNjUuIEJvdGggaGF2ZSB0byBzaWduLCBzbyBhbiBhbnN3ZXIgc3RheXMKc2FmZSBpZiBlaXRoZXIga2luZCBpcyBldmVyIGJyb2tlbi4gVGhlIHNlY29uZCBpcyBsb25nLCBzbyB0aGUgdmF1bHQga2VlcHMgaXRzIFNIQS0yNTYsIGFuZAp0aGUgc2lnbmVyIHNob3dzIHRoZSBrZXkgaXRzZWxmIGVhY2ggdGltZSB0aGV5IHNpZ24uAAAABkh5YnJpZAAAAAAAAgAAA+4AAAAgAAAD7gAAACA=",
        "AAAAAQAAAClBIGNhbGwgdG8gYSBjb250cmFjdCBvbiB0aGUgdmF1bHQncyBsaXN0LgAAAAAAAAAAAAAEQ2FsbAAAAAUAAABZVGhlIGxpc3Qgb2YgYXJndW1lbnRzIGluIFN0ZWxsYXIncyBvd24gZm9ybWF0LCBzbyB3aGF0IGlzIHNpZ25lZCBpcyBleGFjdGx5IHdoYXQgaXMgc2VudC4AAAAAAAAEYXJncwAAAA4AAAAoVGhlIGNvbnRyYWN0J3MgbmFtZSBpbiB0aGUgdmF1bHQncyBsaXN0LgAAAAhjb250cmFjdAAAABAAAAAAAAAACGZ1bmN0aW9uAAAAEQAAAHdUaGUgb25seSBtb25leSB0aGF0IG1heSBsZWF2ZSB0aGUgdmF1bHQgZHVyaW5nIHRoZSBjYWxsLiBFYWNoIGdvZXMgdG8gYSBjb250cmFjdCBvbiB0aGUgbGlzdApvciB0byBhIHBheWVlIGluIHRoZSBib29rLgAAAAAFbW9uZXkAAAAAAAPqAAAH0AAAAAdQYXltZW50AAAAAFRXaGF0IHRoZSBjb250cmFjdCBjYWxscyBpdHMgYXJndW1lbnRzLCBmb3IgdGhlIHNlbnRlbmNlLiBUaGUgdmF1bHQgY2FuJ3QgY2hlY2sgdGhlbS4AAAAFbmFtZXMAAAAAAAPqAAAAEQ==",
        "AAAAAQAAACZBIHNpZ25lcidzIGFuc3dlciBiZWZvcmUgaXQgaXMgb3BlbmVkLgAAAAAAAAAAAARTZWFsAAAAAgAAAEdTSEEtMjU2IG9mIHRoZSBzZW50ZW5jZSB0aGUgc2lnbmVyIHNpZ25lZCwgcHJlZml4ZWQgYXMgU0VQLTUzIHJlcXVpcmVzLgAAAAAEaGFzaAAAA+4AAAAgAAAAV1RoZSBhbnN3ZXIsIGVuY3J5cHRlZCB1bnRpbCB0aGUgcXVlc3Rpb24gb3BlbnMuIFRoZSB2YXVsdCBzdG9yZXMgaXQgYW5kIG5ldmVyIHJlYWRzIGl0LgAAAAAGbG9ja2VkAAAAAAAO",
        "AAAAAQAAAAAAAAAAAAAABUFzc2V0AAAAAAAAAwAAAAAAAAAEY29kZQAAABAAAAArUmVhZCBmcm9tIHRoZSB0b2tlbiBpdHNlbGYsIG5ldmVyIHR5cGVkIGluLgAAAAAIZGVjaW1hbHMAAAAEAAAAAAAAAAV0b2tlbgAAAAAAABM=",
        "AAAAAQAAABpTb21lb25lIHRoZSB2YXVsdCBjYW4gcGF5LgAAAAAAAAAAAAVQYXllZQAAAAAAAAIAAAAAAAAABG5hbWUAAAAQAAAAAAAAAAZ3YWxsZXQAAAAAABM=",
        "AAAAAQAAAAAAAAAAAAAABVJ1bGVzAAAAAAAAAgAAADtIb3cgbWFueSBhbnN3ZXJzIG11c3QgbWF0Y2ggYmVmb3JlIHRoZSB2YXVsdCBkb2VzIGFueXRoaW5nLgAAAAAGbmVlZGVkAAAAAAAEAAAAdUhvdyBsb25nLCBpbiBzZWNvbmRzLCBhIGRlY2lzaW9uIHdhaXRzIHdoZW4gc29tZXRoaW5nIGFib3V0IGl0IGlzIHVudXN1YWwuIEEgY2hhbmdlIHRvIHRoZQp2YXVsdCBpdHNlbGYgYWx3YXlzIHdhaXRzLgAAAAAAAAR3YWl0AAAABg==",
        "AAAAAgAAACRXaGF0IGEgc2lnbmVyIHdhbnRzIHRoZSB2YXVsdCB0byBkby4AAAAAAAAABkFjdGlvbgAAAAAAAwAAAAEAAAAAAAAAA1BheQAAAAABAAAH0AAAAAdQYXltZW50AAAAAAEAAAAAAAAABENhbGwAAAABAAAH0AAAAARDYWxsAAAAAQAAAAAAAAAGQ2hhbmdlAAAAAAABAAAH0AAAAAZDaGFuZ2UAAA==",
        "AAAAAQAAACRBIHNpZ25lcidzIGFuc3dlciBvbmNlIGl0IGlzIG9wZW5lZC4AAAAAAAAABkFuc3dlcgAAAAAAAwAAAAAAAAAGYWN0aW9uAAAAAAfQAAAABkFjdGlvbgAAAAAAO1JhbmRvbSwgc28gbm9ib2R5IGNhbiB3b3JrIG91dCBhIHNlYWxlZCBhbnN3ZXIgYnkgZ3Vlc3NpbmcuAAAAAAZzZWNyZXQAAAAAA+4AAAAQAAAAAAAAAAZzaWduZXIAAAAAABM=",
        "AAAAAgAAAGFBIGNoYW5nZSB0byB0aGUgdmF1bHQgaXRzZWxmLiBUaGUgbmFtZSBvZiBhIHBheWVlLCBhIGNvbnRyYWN0IG9yIGEgc2lnbmVyIGlzIGFzIHRoZSB2YXVsdCBoYXMgaXQuAAAAAAAAAAAAAAZDaGFuZ2UAAAAAAAcAAAABAAAAAAAAAAhBZGRQYXllZQAAAAEAAAfQAAAABVBheWVlAAAAAAAAAQAAAAAAAAALUmVtb3ZlUGF5ZWUAAAAAAQAAABAAAAABAAAAAAAAAAtBZGRDb250cmFjdAAAAAABAAAH0AAAAAlDb250cmFjdDIAAAAAAAABAAAAAAAAAA5SZW1vdmVDb250cmFjdAAAAAAAAQAAABAAAAABAAAAOlNvbWVvbmUgbmV3LCBhbmQgaG93IG1hbnkgYW5zd2VycyBtdXN0IG1hdGNoIGZyb20gdGhlbiBvbi4AAAAAAAlBZGRTaWduZXIAAAAAAAACAAAH0AAAAAZTaWduZXIAAAAAAAQAAAABAAAARFRoZSBzaWduZXIgd2hvIGxlYXZlcywgYW5kIGhvdyBtYW55IGFuc3dlcnMgbXVzdCBtYXRjaCBmcm9tIHRoZW4gb24uAAAADFJlbW92ZVNpZ25lcgAAAAIAAAAQAAAABAAAAAEAAABZUHV0cyBzb21lb25lIGVsc2UsIG9yIHRoZSBzYW1lIHBlcnNvbiB3aXRoIGFub3RoZXIgd2FsbGV0IG9yIGtleSwgaW4gdGhpcyBzaWduZXIncyBwbGFjZS4AAAAAAAANUmVwbGFjZVNpZ25lcgAAAAAAAAIAAAAQAAAH0AAAAAZTaWduZXIAAA==",
        "AAAAAQAAAChPbmUgb2YgdGhlIHBlb3BsZSB3aG8gY29udHJvbCB0aGUgdmF1bHQuAAAAAAAAAAZTaWduZXIAAAAAAAMAAAAAAAAAA2tleQAAAAfQAAAAA0tleQAAAAAAAAAABG5hbWUAAAAQAAAAREFza3MgcXVlc3Rpb25zIGFuZCBzdG9wcyBkZWNpc2lvbnMgd2l0aCB0aGlzIHdhbGxldCdzIGF1dGhvcmlzYXRpb24uAAAABndhbGxldAAAAAAAEw==",
        "AAAAAgAAAAAAAAAAAAAABlN0YXR1cwAAAAAABwAAAAAAAAAxVGFraW5nIGFuc3dlcnMsIG9yIHdhaXRpbmcgZm9yIHRoZW0gdG8gYmUgb3BlbmVkLgAAAAAAAAVBc2tlZAAAAAAAAAEAAACmRW5vdWdoIGFuc3dlcnMgbWF0Y2hlZCwgYnV0IHNvbWV0aGluZyB3YXMgdW51c3VhbC4gSG9sZHMgdGhlIHRpbWUgdGhlIHdhaXQgZW5kcy4gRnJvbSB0aGVuCm9uIGFueW9uZSBjYW4gcnVuIGl0LCBhbmQgdW50aWwgc29tZW9uZSBkb2VzLCBhbnkgc2lnbmVyIGNhbiBzdGlsbCBzdG9wIGl0LgAAAAAAB1dhaXRpbmcAAAAAAgAAB9AAAAAGQWN0aW9uAAAAAAAGAAAAAQAAADBJdCB3YXMgcGFpZCwgb3IgdGhlIGNhbGwgb3IgdGhlIGNoYW5nZSB3YXMgbWFkZS4AAAAERG9uZQAAAAEAAAfQAAAABkFjdGlvbgAAAAAAAAAAACdUb28gZmV3IGFuc3dlcnMgbWF0Y2hlZC4gTm90aGluZyBtb3ZlZC4AAAAAB05vTWF0Y2gAAAAAAQAAAFhBIHNpZ25lciBzdG9wcGVkIGl0IHdoaWxlIGl0IHdhaXRlZC4gSG9sZHMgd2hhdCB3YXMgc3RvcHBlZCwgYW5kIHdobyBkaWQuIE5vdGhpbmcgbW92ZWQuAAAAB1N0b3BwZWQAAAAAAgAAB9AAAAAGQWN0aW9uAAAAAAATAAAAAQAAAFFBIHNpZ25lciBnYXZlIHVwIG9uIGl0IGJlZm9yZSBhbnl0aGluZyB3YXMgZGVjaWRlZC4gSG9sZHMgd2hvIGRpZC4gTm90aGluZyBtb3ZlZC4AAAAAAAAJQWJhbmRvbmVkAAAAAAAAAQAAABMAAAAAAAAASFRoZSBzaWduZXJzIGNoYW5nZWQgYmVmb3JlIGl0IHdhcyBzZXR0bGVkLCBzbyBpdCBpcyBvdmVyLiBOb3RoaW5nIG1vdmVkLgAAAAlDYWxsZWRPZmYAAAA=",
        "AAAAAQAAAAAAAAAAAAAAB1BheW1lbnQAAAAAAwAAAB1JbiB0aGUgdG9rZW4ncyBzbWFsbGVzdCB1bml0LgAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAABWFzc2V0AAAAAAAAEAAAAAAAAAAFcGF5ZWUAAAAAAAAQ",
        "AAAAAQAAAB5BIGNvbnRyYWN0IHRoZSB2YXVsdCBjYW4gY2FsbC4AAAAAAAAAAAAJQ29udHJhY3QyAAAAAAAAAgAAAAAAAAAHYWRkcmVzcwAAAAATAAAAAAAAAARuYW1lAAAAEA==",
        "AAAAAQAAADJBbiBhc3NldCBhcyBpdCBpcyBnaXZlbiB3aGVuIHRoZSB2YXVsdCBpcyBjcmVhdGVkLgAAAAAAAAAAAAhOZXdBc3NldAAAAAIAAAAAAAAABGNvZGUAAAAQAAAAAAAAAAV0b2tlbgAAAAAAABM=",
        "AAAAAQAAAAAAAAAAAAAACFF1ZXN0aW9uAAAABgAAAD9UaGUgYW5zd2VycyBvcGVuZWQgc28gZmFyLCBrZXB0IGFzIHRoZSByZWNvcmQgb2Ygd2hvIHNhaWQgd2hhdC4AAAAAB2Fuc3dlcnMAAAAD6gAAB9AAAAAGQW5zd2VyAAAAAAAAAAAACGFza2VkX2J5AAAAEwAAAAAAAAACaWQAAAAAAAQAAABPV2hhdCB0aGUgcXVlc3Rpb24gaXMgYWJvdXQsIHN1Y2ggYXMgIkludm9pY2UgMTA0MiIuIE5ldmVyIGEgcGF5ZWUgb3IgYW4gYW1vdW50LgAAAAAFbGFiZWwAAAAAAAAQAAAALVdoZW4gdGhlIGFuc3dlcnMgb3BlbiwgaW4gc2Vjb25kcyBzaW5jZSAxOTcwLgAAAAAAAAhvcGVuc19hdAAAAAYAAAAAAAAABnN0YXR1cwAAAAAH0AAAAAZTdGF0dXMAAA==",
        "AAAAAQAAAAAAAAAAAAAACFNldHRpbmdzAAAABQAAAAAAAAAGYXNzZXRzAAAAAAPqAAAH0AAAAAVBc3NldAAAAAAAACZUaGUgb25seSBjb250cmFjdHMgdGhlIHZhdWx0IGNhbiBjYWxsLgAAAAAACWNvbnRyYWN0cwAAAAAAA+oAAAfQAAAACUNvbnRyYWN0MgAAAAAAADlXaGF0IHRoZSBzaWduZXJzIGNhbGwgdGhpcyB2YXVsdCwgc3VjaCBhcyAiU3R1ZGlvIG1vbmV5Ii4AAAAAAAAEbmFtZQAAABAAAAAAAAAABXJ1bGVzAAAAAAAH0AAAAAVSdWxlcwAAAAAAAAAAAAAHc2lnbmVycwAAAAPqAAAH0AAAAAZTaWduZXIAAA==",
        "AAAAAgAAADFBIHNpZ25hdHVyZSBvZiB0aGUgc2FtZSBraW5kIGFzIHRoZSBzaWduZXIncyBrZXkuAAAAAAAAAAAAAAlTaWduYXR1cmUAAAAAAAACAAAAAQAAAAAAAAAHRWQyNTUxOQAAAAABAAAD7gAAAEAAAAABAAAAR1RoZSBvcmRpbmFyeSBzaWduYXR1cmUsIHRoZSBxdWFudHVtLXNhZmUga2V5IGl0c2VsZiwgYW5kIGl0cyBzaWduYXR1cmUuAAAAAAZIeWJyaWQAAAAAAAMAAAPuAAAAQAAAA+4AAAegAAAD7gAADO0=",
        "AAAABAAAACZFdmVyeSB3YXkgdGhlIHZhdWx0IGNhbiByZWZ1c2UgYSBjYWxsLgAAAAAAAAAAAAVFcnJvcgAAAAAAACQAAAAnQSB2YXVsdCBuZWVkcyBiZXR3ZWVuIDMgYW5kIDE1IHNpZ25lcnMuAAAAABRXcm9uZ051bWJlck9mU2lnbmVycwAAAAEAAABdVGhlIG51bWJlciBuZWVkZWQgbXVzdCBiZSBhdCBsZWFzdCB0d28sIG92ZXIgaGFsZiBvZiB0aGUgc2lnbmVycywgYW5kIGZld2VyIHRoYW4gYWxsIG9mIHRoZW0uAAAAAAAAEVdyb25nTnVtYmVyTmVlZGVkAAAAAAAAAgAAADBUaGUgd2FpdCBtdXN0IGJlIGJldHdlZW4gb25lIG1pbnV0ZSBhbmQgMTQgZGF5cy4AAAAJV3JvbmdXYWl0AAAAAAAAAwAAAFxOYW1lcywgbGFiZWxzIGFuZCBjb2RlcyBtYXkgb25seSB1c2UgcGxhaW4gY2hhcmFjdGVycywgc28gYSBzaWduZWQgc2VudGVuY2UgaGFzIG9uZSBtZWFuaW5nLgAAAA5UZXh0Tm90QWxsb3dlZAAAAAAABAAAAFpBIG5hbWUsIGEgc2lnbmVyJ3Mgd2FsbGV0IG9yIGtleSwgb3IgdGhlIGFkZHJlc3Mgb2YgYW4gYXNzZXQgb3IgYSBjb250cmFjdCBpcyB0aGVyZSB0d2ljZS4AAAAAAAlEdXBsaWNhdGUAAAAAAAAFAAAASEEgdmF1bHQgbmVlZHMgYXQgbGVhc3Qgb25lIGFzc2V0LCBhbmQgZWFjaCBtYXkgaGF2ZSBhdCBtb3N0IDE4IGRlY2ltYWxzLgAAABFBc3NldE5vdFN1cHBvcnRlZAAAAAAAAAYAAAAfQSB2YXVsdCBjYW4ndCBiZSBpdHMgb3duIHBheWVlLgAAAAAPUGF5ZWVOb3RBbGxvd2VkAAAAAAcAAAAhQSBjaGFuZ2UgaGFzIHRvIGNoYW5nZSBzb21ldGhpbmcuAAAAAAAAC05vdGhpbmdUb0RvAAAAAAgAAAA9QSBjb250cmFjdCBvbiB0aGUgbGlzdCBkb2Vzbid0IGV4aXN0LCBvciBpcyB0aGUgdmF1bHQgaXRzZWxmLgAAAAAAABJDb250cmFjdE5vdEFsbG93ZWQAAAAAAAkAAABmVGhpcyBuYW1lIHN0b29kIGZvciBhbm90aGVyIGFkZHJlc3MgYmVmb3JlLiBBIG5ldyBhZGRyZXNzIG5lZWRzIGEgbmV3IG5hbWUsIHNvIG5vYm9keSBjYW4gbWl4CnRoZW0gdXAuAAAAAAAJTmFtZVRha2VuAAAAAAAACgAAADRBIHZhdWx0IGNhbiBoYXZlIGF0IG1vc3QgNTAgcGF5ZWVzIGFuZCA1MCBjb250cmFjdHMuAAAACExpc3RGdWxsAAAACwAAAChPbmx5IGEgc2lnbmVyIG9mIHRoaXMgdmF1bHQgY2FuIGRvIHRoaXMuAAAACk5vdEFTaWduZXIAAAAAABQAAAA9QSBxdWVzdGlvbiBtdXN0IG9wZW4gYmV0d2VlbiBvbmUgbWludXRlIGFuZCAxNCBkYXlzIGZyb20gbm93LgAAAAAAABBXcm9uZ09wZW5pbmdUaW1lAAAAFQAAACZUaGVyZSBpcyBubyBxdWVzdGlvbiB3aXRoIHRoaXMgbnVtYmVyLgAAAAAADk5vU3VjaFF1ZXN0aW9uAAAAAAAWAAAARkFuc3dlcnMgY2xvc2UgMzAgc2Vjb25kcyBiZWZvcmUgdGhleSBvcGVuLCBvciB3aGVuIHRoZSBzaWduZXJzIGNoYW5nZS4AAAAAAA1TZWFsaW5nQ2xvc2VkAAAAAAAAFwAAAD1UaGlzIHNpZ25lciBoYXMgYWxyZWFkeSBhbnN3ZXJlZC4gQW4gYW5zd2VyIGNhbid0IGJlIGNoYW5nZWQuAAAAAAAADUFscmVhZHlTZWFsZWQAAAAAAAAYAAAAMlRoZSBsb2NrZWQgY29weSBvZiBhbiBhbnN3ZXIgaXMgZW1wdHkgb3IgdG9vIGxvbmcuAAAAAAAPV3JvbmdMb2NrZWRTaXplAAAAABkAAABSVGhlIHNpZ25hdHVyZSB3YXMgbWFkZSB3aXRoIGFub3RoZXIga2V5IHRoYW4gdGhlIG9uZSB0aGlzIHNpZ25lciBoYXMgaW4gdGhlIHZhdWx0LgAAAAAACFdyb25nS2V5AAAAGgAAAD1JdCBpc24ndCB0aW1lIHRvIG9wZW4gdGhlIGFuc3dlcnMgeWV0LCBvciB0byBnaXZlIHVwIG9uIHRoZW0uAAAAAAAACFRvb0Vhcmx5AAAAKAAAAD1UaGlzIHF1ZXN0aW9uIGhhcyBhbHJlYWR5IGJlZW4gZGVjaWRlZCwgb3IgaXQgd2FzIGNhbGxlZCBvZmYuAAAAAAAADkFscmVhZHlEZWNpZGVkAAAAAAApAAAAKlRoZSBzYW1lIHNpZ25lcidzIGFuc3dlciB3YXMgcGFzc2VkIHR3aWNlLgAAAAAADkFuc3dlclJlcGVhdGVkAAAAAAAqAAAAM1RoaXMgc2lnbmVyIGRpZG4ndCBzZWFsIGFuIGFuc3dlciB0byB0aGlzIHF1ZXN0aW9uLgAAAAANTm90aGluZ1NlYWxlZAAAAAAAACsAAAAsVGhlIGFuc3dlciBpc24ndCB0aGUgb25lIHRoaXMgc2lnbmVyIHNlYWxlZC4AAAAQTm90V2hhdFdhc1NlYWxlZAAAACwAAAAkVGhlIHBheWVlIGlzbid0IGluIHRoZSB2YXVsdCdzIGJvb2suAAAADFVua25vd25QYXllZQAAAC0AAAAiVGhlIHZhdWx0IGRvZXNuJ3QgaG9sZCB0aGlzIGFzc2V0LgAAAAAADFVua25vd25Bc3NldAAAAC4AAAAhQW4gYW1vdW50IG11c3QgYmUgbW9yZSB0aGFuIHplcm8uAAAAAAAAC1dyb25nQW1vdW50AAAAAC8AAACVU29tZSBhbnN3ZXJzIGhhdmVuJ3QgYmVlbiBvcGVuZWQgeWV0LiBGb3IgdGhlIGZpcnN0IHRlbiBtaW51dGVzIGFsbCBvZiB0aGVtIGFyZSBuZWVkZWQsIGFuZAphZnRlciB0aGF0IG9ubHkgdGhvc2UgdGhhdCBjb3VsZCBzdGlsbCBjaGFuZ2UgdGhlIHJlc3VsdC4AAAAAAAAOQW5zd2Vyc01pc3NpbmcAAAAAADAAAABRTm9ib2R5IG9wZW5lZCB0aGlzIHF1ZXN0aW9uIGluIHRpbWUuIE5vdGhpbmcgbW92ZWQsIGFuZCBpdCBoYXMgdG8gYmUgYXNrZWQgYWdhaW4uAAAAAAAAB1Rvb0xhdGUAAAAAMQAAAKVUaGUgdG9rZW4gcmVmdXNlZCB0aGUgcGF5bWVudC4gVGhlIHZhdWx0IG1heSBub3QgaG9sZCBlbm91Z2gsIG9yIHRoZSBwYXllZSBtYXkgbm90IGJlIGFibGUgdG8KcmVjZWl2ZSB0aGlzIGFzc2V0IHlldC4gTm90aGluZyB3YXMgcmVjb3JkZWQsIHNvIGl0IGNhbiBiZSB0cmllZCBhZ2Fpbi4AAAAAAAANUGF5bWVudEZhaWxlZAAAAAAAADIAAAAnVGhlIGNvbnRyYWN0IGlzbid0IG9uIHRoZSB2YXVsdCdzIGxpc3QuAAAAAA9Vbmtub3duQ29udHJhY3QAAAAAMwAAAFFUaGlzIGNhbGwgY2FuJ3QgYmUgcHV0IGludG8gd29yZHMgaW4gZnVsbCwgc28gbm9ib2R5IGNvdWxkIGtub3cgd2hhdCB0aGV5IHNpZ25lZC4AAAAAAAAKQ2FudEJlU2FpZAAAAAAANAAAAGFUaGlzIHdvdWxkIHNwZW5kIG9uZSBvZiB0aGUgdmF1bHQncyBhc3NldHMgYnkgY2FsbGluZyBpdHMgdG9rZW4uIEEgcGF5bWVudCBkb2VzIHRoYXQsIHRvIGEKcGF5ZWUuAAAAAAAAClVzZVBheW1lbnQAAAAAADUAAAB/VGhlIGNvbnRyYWN0IHJlZnVzZWQgdGhlIGNhbGwsIG9yIGl0IHRyaWVkIHRvIHRha2UgbW9uZXkgdGhlIGNhbGwgZG9lc24ndCBuYW1lLiBOb3RoaW5nIHdhcwpyZWNvcmRlZCwgc28gaXQgY2FuIGJlIHRyaWVkIGFnYWluLgAAAAAKQ2FsbEZhaWxlZAAAAAAANgAAACVUaGVyZSBpcyBub3RoaW5nIGhlcmUgdG8gcnVuIG9yIHN0b3AuAAAAAAAACk5vdFdhaXRpbmcAAAAAADwAAAA7VGhlIHdhaXQgaXNuJ3Qgb3ZlciB5ZXQsIHNvIGFueSBzaWduZXIgY2FuIHN0aWxsIHN0b3AgdGhpcy4AAAAADFN0aWxsV2FpdGluZwAAAD0AAACUVGhpcyBzaWduZXIgaGFzIGFscmVhZHkgc3RvcHBlZCBhIGNoYW5nZSB0aGF0IHRha2VzIGF3YXkgYSBzaWduZXIncyBwbGFjZS4gVGhlIG90aGVycyBoYXZlCmFza2VkIGFnYWluIHNpbmNlLCBzbyBub3cgaXQgaXMgZm9yIHNvbWVvbmUgZWxzZSB0byBzdG9wLgAAAA1DYW50U3RvcEFnYWluAAAAAAAAPg==",
        "AAAABQAAAAAAAAAAAAAABFBhaWQAAAABAAAABHBhaWQAAAAEAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAABAAAAAAAAAAVwYXllZQAAAAAAABAAAAAAAAAAAAAAAAVhc3NldAAAAAAAABAAAAAAAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAABUFza2VkAAAAAAAAAQAAAAVhc2tlZAAAAAAAAAQAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAAAAAAAAAAABWxhYmVsAAAAAAAAEAAAAAAAAAAAAAAACG9wZW5zX2F0AAAABgAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAABkNhbGxlZAAAAAAAAQAAAAZjYWxsZWQAAAAAAAMAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAACGNvbnRyYWN0AAAAEAAAAAAAAAAAAAAACGZ1bmN0aW9uAAAAEQAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAABlNlYWxlZAAAAAAAAQAAAAZzZWFsZWQAAAAAAAMAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAEAAAAAAAAABGhhc2gAAAPuAAAAIAAAAAAAAAAC",
        "AAAABQAAAENUaGUgdmF1bHQncyBwYXllZXMsIGNvbnRyYWN0cyBvciBzaWduZXJzIGFyZSBkaWZmZXJlbnQgZnJvbSBub3cgb24uAAAAAAAAAAAHQ2hhbmdlZAAAAAABAAAAB2NoYW5nZWQAAAAAAgAAAAAAAAAIcXVlc3Rpb24AAAAEAAAAAQAAAAAAAAAGY2hhbmdlAAAAAAfQAAAABkNoYW5nZQAAAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAB05vTWF0Y2gAAAAAAQAAAAhub19tYXRjaAAAAAEAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAC",
        "AAAABQAAAAAAAAAAAAAAB1N0b3BwZWQAAAAAAQAAAAdzdG9wcGVkAAAAAAIAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAEAAAAC",
        "AAAABQAAAAAAAAAAAAAAB1dhaXRpbmcAAAAAAQAAAAd3YWl0aW5nAAAAAAIAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABXVudGlsAAAAAAAABgAAAAAAAAAC",
      ]),
      options,
    );
  }

  static deploy<T = Client>(
    args: {
      name: string;
      signers: Array<Signer>;
      rules: Rules;
      assets: Array<NewAsset>;
      payees: Array<Payee>;
      contracts: Array<Contract2>;
    },
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & { salt?: Uint8Array; address?: string } & (
        | { wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never }
        | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never }
      ),
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(args, options);
  }
  public readonly fromJson = {
    ask: this.txFromJson<Result<number, Error>>,
    run: this.txFromJson<Result<Status, Error>>,
    open: this.txFromJson<Result<Status, Error>>,
    seal: this.txFromJson<Result<null, Error>>,
    stop: this.txFromJson<Result<null, Error>>,
    former: this.txFromJson<string | null>,
    latest: this.txFromJson<number>,
    payees: this.txFromJson<Array<Payee>>,
    sealed: this.txFromJson<Seal | null>,
    version: this.txFromJson<string>,
    question: this.txFromJson<Result<Question, Error>>,
    settings: this.txFromJson<Settings>,
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

  /**
   * Parse a raw contract event (topics + data) into a typed {@link ContractEvent}.
   */
  parseEvent(topics: xdr.ScVal[] | string[], data: xdr.ScVal | string): ContractEvent | undefined {
    return this.spec.parseEvent(topics, data) as ContractEvent | undefined;
  }
  /**
   * Build a topics filter row for the "Paid" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  paidEventFilter(topicValues?: { question?: number }): string[] {
    return this.spec.eventTopicFilter("Paid", topicValues);
  }
  /**
   * Build a topics filter row for the "Asked" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  askedEventFilter(topicValues?: { question?: number }): string[] {
    return this.spec.eventTopicFilter("Asked", topicValues);
  }
  /**
   * Build a topics filter row for the "Called" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  calledEventFilter(topicValues?: { question?: number }): string[] {
    return this.spec.eventTopicFilter("Called", topicValues);
  }
  /**
   * Build a topics filter row for the "Sealed" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  sealedEventFilter(topicValues?: { question?: number; signer?: string | Address }): string[] {
    return this.spec.eventTopicFilter("Sealed", topicValues);
  }
  /**
   * Build a topics filter row for the "Changed" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  changedEventFilter(topicValues?: { question?: number }): string[] {
    return this.spec.eventTopicFilter("Changed", topicValues);
  }
  /**
   * Build a topics filter row for the "NoMatch" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  noMatchEventFilter(topicValues?: { question?: number }): string[] {
    return this.spec.eventTopicFilter("NoMatch", topicValues);
  }
  /**
   * Build a topics filter row for the "Stopped" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  stoppedEventFilter(topicValues?: { question?: number; signer?: string | Address }): string[] {
    return this.spec.eventTopicFilter("Stopped", topicValues);
  }
  /**
   * Build a topics filter row for the "Waiting" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  waitingEventFilter(topicValues?: { question?: number }): string[] {
    return this.spec.eventTopicFilter("Waiting", topicValues);
  }
}
