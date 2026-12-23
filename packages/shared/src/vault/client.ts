import {Error, Status, Answer, Signature, Payee, Seal, Question, Settings, Signer, Rules, NewAsset, Contract2, ContractEvent} from './types.js';
import {Result, Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address, xdr} from '@stellar/stellar-sdk';

export interface Client {
  /**
   * Opens a question, such as "Invoice 1042", and returns its number. The label never says what
   * to do, so there is nothing for the other signers to wave through.
   */
  ask(args: { signer: string | Address; label: string; opens_at: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<number, Error>>>;
  /**
   * Does what was waiting, if its wait is over and nobody has stopped it.
   */
  run(args: { question: number }, options?: MethodOptions): Promise<AssembledTransaction<Result<Status, Error>>>;
  /**
   * Opens the answers once their time has come, and does what they say if they match.
   */
  open(args: { question: number; answers: Array<Answer> }, options?: MethodOptions): Promise<AssembledTransaction<Result<Status, Error>>>;
  /**
   * Stores a signer's sealed answer. Each signer has one, and it can't be changed.
   *
   * The signature shows what the signer read, and the authorisation shows that they meant it for
   * this question. The vault can't read a sealed hash, so without the second, anyone could hand
   * in something else the signer once signed and use up their only answer.
   */
  seal(args: { question: number; signer: string | Address; hash: Uint8Array; signature: Signature; locked: Uint8Array }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, Error>>>;
  /**
   * Ends a question for good, so nothing can come of it. Any one signer can do this while its
   * decision waits, or once it has gone ten minutes without being settled.
   */
  stop(args: { signer: string | Address; question: number }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, Error>>>;
  /**
   * The number of the newest question. Questions are numbered from 1.
   */
  latest(options?: MethodOptions): Promise<AssembledTransaction<number>>;
  payees(options?: MethodOptions): Promise<AssembledTransaction<Array<Payee>>>;
  /**
   * A signer's sealed answer, if they have given one and it hasn't expired.
   */
  sealed(args: { question: number; signer: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<Seal | null>>;
  /**
   * The release this vault runs, so anyone can compare it with the published source.
   */
  version(options?: MethodOptions): Promise<AssembledTransaction<string>>;
  question(args: { question: number }, options?: MethodOptions): Promise<AssembledTransaction<Result<Question, Error>>>;
  settings(options?: MethodOptions): Promise<AssembledTransaction<Settings>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAAAAAAAJ1PcGVucyBhIHF1ZXN0aW9uLCBzdWNoIGFzICJJbnZvaWNlIDEwNDIiLCBhbmQgcmV0dXJucyBpdHMgbnVtYmVyLiBUaGUgbGFiZWwgbmV2ZXIgc2F5cyB3aGF0CnRvIGRvLCBzbyB0aGVyZSBpcyBub3RoaW5nIGZvciB0aGUgb3RoZXIgc2lnbmVycyB0byB3YXZlIHRocm91Z2guAAAAAAAAA2FzawAAAAADAAAAAAAAAAZzaWduZXIAAAAAABMAAAAAAAAABWxhYmVsAAAAAAAAEAAAAAAAAAAIb3BlbnNfYXQAAAAGAAAAAQAAA+kAAAAEAAAH0AAAAAVFcnJvcgAAAA==", "AAAAAAAAAEVEb2VzIHdoYXQgd2FzIHdhaXRpbmcsIGlmIGl0cyB3YWl0IGlzIG92ZXIgYW5kIG5vYm9keSBoYXMgc3RvcHBlZCBpdC4AAAAAAAADcnVuAAAAAAEAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAPpAAAH0AAAAAZTdGF0dXMAAAAAB9AAAAAFRXJyb3IAAAA=", "AAAAAAAAAFFPcGVucyB0aGUgYW5zd2VycyBvbmNlIHRoZWlyIHRpbWUgaGFzIGNvbWUsIGFuZCBkb2VzIHdoYXQgdGhleSBzYXkgaWYgdGhleSBtYXRjaC4AAAAAAAAEb3BlbgAAAAIAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAAAAAAHYW5zd2VycwAAAAPqAAAH0AAAAAZBbnN3ZXIAAAAAAAEAAAPpAAAH0AAAAAZTdGF0dXMAAAAAB9AAAAAFRXJyb3IAAAA=", "AAAAAAAAAU9TdG9yZXMgYSBzaWduZXIncyBzZWFsZWQgYW5zd2VyLiBFYWNoIHNpZ25lciBoYXMgb25lLCBhbmQgaXQgY2FuJ3QgYmUgY2hhbmdlZC4KClRoZSBzaWduYXR1cmUgc2hvd3Mgd2hhdCB0aGUgc2lnbmVyIHJlYWQsIGFuZCB0aGUgYXV0aG9yaXNhdGlvbiBzaG93cyB0aGF0IHRoZXkgbWVhbnQgaXQgZm9yCnRoaXMgcXVlc3Rpb24uIFRoZSB2YXVsdCBjYW4ndCByZWFkIGEgc2VhbGVkIGhhc2gsIHNvIHdpdGhvdXQgdGhlIHNlY29uZCwgYW55b25lIGNvdWxkIGhhbmQKaW4gc29tZXRoaW5nIGVsc2UgdGhlIHNpZ25lciBvbmNlIHNpZ25lZCBhbmQgdXNlIHVwIHRoZWlyIG9ubHkgYW5zd2VyLgAAAAAEc2VhbAAAAAUAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAAAAAAGc2lnbmVyAAAAAAATAAAAAAAAAARoYXNoAAAD7gAAACAAAAAAAAAACXNpZ25hdHVyZQAAAAAAB9AAAAAJU2lnbmF0dXJlAAAAAAAAAAAAAAZsb2NrZWQAAAAAAA4AAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA", "AAAAAAAAAKBFbmRzIGEgcXVlc3Rpb24gZm9yIGdvb2QsIHNvIG5vdGhpbmcgY2FuIGNvbWUgb2YgaXQuIEFueSBvbmUgc2lnbmVyIGNhbiBkbyB0aGlzIHdoaWxlIGl0cwpkZWNpc2lvbiB3YWl0cywgb3Igb25jZSBpdCBoYXMgZ29uZSB0ZW4gbWludXRlcyB3aXRob3V0IGJlaW5nIHNldHRsZWQuAAAABHN0b3AAAAACAAAAAAAAAAZzaWduZXIAAAAAABMAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=", "AAAAAAAAAEFUaGUgbnVtYmVyIG9mIHRoZSBuZXdlc3QgcXVlc3Rpb24uIFF1ZXN0aW9ucyBhcmUgbnVtYmVyZWQgZnJvbSAxLgAAAAAAAAZsYXRlc3QAAAAAAAAAAAABAAAABA==", "AAAAAAAAAAAAAAAGcGF5ZWVzAAAAAAAAAAAAAQAAA+oAAAfQAAAABVBheWVlAAAA", "AAAAAAAAAEdBIHNpZ25lcidzIHNlYWxlZCBhbnN3ZXIsIGlmIHRoZXkgaGF2ZSBnaXZlbiBvbmUgYW5kIGl0IGhhc24ndCBleHBpcmVkLgAAAAAGc2VhbGVkAAAAAAACAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAEAAAPoAAAH0AAAAARTZWFs", "AAAAAAAAAFBUaGUgcmVsZWFzZSB0aGlzIHZhdWx0IHJ1bnMsIHNvIGFueW9uZSBjYW4gY29tcGFyZSBpdCB3aXRoIHRoZSBwdWJsaXNoZWQgc291cmNlLgAAAAd2ZXJzaW9uAAAAAAAAAAABAAAAEA==", "AAAAAAAAAAAAAAAIcXVlc3Rpb24AAAABAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAABAAAD6QAAB9AAAAAIUXVlc3Rpb24AAAfQAAAABUVycm9yAAAA", "AAAAAAAAAAAAAAAIc2V0dGluZ3MAAAAAAAAAAQAAB9AAAAAIU2V0dGluZ3M=", "AAAAAAAAAOtDcmVhdGVzIGEgdmF1bHQuIFdob2V2ZXIgY3JlYXRlcyBpdCBnZXRzIG5vIHNwZWNpYWwgcmlnaHRzIG92ZXIgaXQsIGFuZCBub3RoaW5nIGdpdmVuIGhlcmUKY2FuIGJlIGNoYW5nZWQgbGF0ZXIuCgpUaGUgcGF5ZWVzIGFuZCBjb250cmFjdHMgYXJlIHRoZSBvbmx5IGFkZHJlc3NlcyBldmVyIHR5cGVkIGluLCBzbyB0aGUgc2lnbmVycyBzaG91bGQgY2hlY2sgdGhlbQpiZWZvcmUgYW55IG1vbmV5IGdvZXMgaW4uAAAAAA1fX2NvbnN0cnVjdG9yAAAAAAAABgAAAAAAAAAEbmFtZQAAABAAAAAAAAAAB3NpZ25lcnMAAAAD6gAAB9AAAAAGU2lnbmVyAAAAAAAAAAAABXJ1bGVzAAAAAAAH0AAAAAVSdWxlcwAAAAAAAAAAAAAGYXNzZXRzAAAAAAPqAAAH0AAAAAhOZXdBc3NldAAAAAAAAAAGcGF5ZWVzAAAAAAPqAAAH0AAAAAVQYXllZQAAAAAAAAAAAAAJY29udHJhY3RzAAAAAAAD6gAAB9AAAAAJQ29udHJhY3QyAAAAAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==", "AAAAAgAAALBXaGF0IGEgc2lnbmVyJ3Mgc2VudGVuY2VzIGFyZSBjaGVja2VkIHdpdGguIEl0IGlzIGdpdmVuIHNlcGFyYXRlbHkgZnJvbSB0aGVpciB3YWxsZXQsIGJlY2F1c2UgYW4KYWNjb3VudCdzIG93biBrZXkgY2FuIGJlIHN3aXRjaGVkIG9mZiwgc28gaXQgY2FuJ3QgYmUgYXNzdW1lZCBmcm9tIHRoZSBhZGRyZXNzLgAAAAAAAAADS2V5AAAAAAIAAAABAAAAKFRoZSBraW5kIG9mIGtleSBTdGVsbGFyJ3MgYWNjb3VudHMgaGF2ZS4AAAAHRWQyNTUxOQAAAAABAAAD7gAAACAAAAABAAAAeEEgcXVhbnR1bS1zYWZlIGtleS4gSXQgaXMgbG9uZywgc28gdGhlIHZhdWx0IGtlZXBzIGl0cyBTSEEtMjU2LCBhbmQgdGhlIHNpZ25lciBzaG93cyB0aGUga2V5Cml0c2VsZiBlYWNoIHRpbWUgdGhleSBzaWduLgAAAAdNbERzYTY1AAAAAAEAAAPuAAAAIA==", "AAAAAQAAAClBIGNhbGwgdG8gYSBjb250cmFjdCBvbiB0aGUgdmF1bHQncyBsaXN0LgAAAAAAAAAAAAAEQ2FsbAAAAAUAAABZVGhlIGxpc3Qgb2YgYXJndW1lbnRzIGluIFN0ZWxsYXIncyBvd24gZm9ybWF0LCBzbyB3aGF0IGlzIHNpZ25lZCBpcyBleGFjdGx5IHdoYXQgaXMgc2VudC4AAAAAAAAEYXJncwAAAA4AAAAoVGhlIGNvbnRyYWN0J3MgbmFtZSBpbiB0aGUgdmF1bHQncyBsaXN0LgAAAAhjb250cmFjdAAAABAAAAAAAAAACGZ1bmN0aW9uAAAAEQAAAHdUaGUgb25seSBtb25leSB0aGF0IG1heSBsZWF2ZSB0aGUgdmF1bHQgZHVyaW5nIHRoZSBjYWxsLiBFYWNoIGdvZXMgdG8gYSBjb250cmFjdCBvbiB0aGUgbGlzdApvciB0byBhIHBheWVlIGluIHRoZSBib29rLgAAAAAFbW9uZXkAAAAAAAPqAAAH0AAAAAdQYXltZW50AAAAAFRXaGF0IHRoZSBjb250cmFjdCBjYWxscyBpdHMgYXJndW1lbnRzLCBmb3IgdGhlIHNlbnRlbmNlLiBUaGUgdmF1bHQgY2FuJ3QgY2hlY2sgdGhlbS4AAAAFbmFtZXMAAAAAAAPqAAAAEQ==", "AAAAAQAAACZBIHNpZ25lcidzIGFuc3dlciBiZWZvcmUgaXQgaXMgb3BlbmVkLgAAAAAAAAAAAARTZWFsAAAAAgAAAEdTSEEtMjU2IG9mIHRoZSBzZW50ZW5jZSB0aGUgc2lnbmVyIHNpZ25lZCwgcHJlZml4ZWQgYXMgU0VQLTUzIHJlcXVpcmVzLgAAAAAEaGFzaAAAA+4AAAAgAAAAV1RoZSBhbnN3ZXIsIGVuY3J5cHRlZCB1bnRpbCB0aGUgcXVlc3Rpb24gb3BlbnMuIFRoZSB2YXVsdCBzdG9yZXMgaXQgYW5kIG5ldmVyIHJlYWRzIGl0LgAAAAAGbG9ja2VkAAAAAAAO", "AAAAAQAAAAAAAAAAAAAABUFzc2V0AAAAAAAAAwAAAAAAAAAEY29kZQAAABAAAAArUmVhZCBmcm9tIHRoZSB0b2tlbiBpdHNlbGYsIG5ldmVyIHR5cGVkIGluLgAAAAAIZGVjaW1hbHMAAAAEAAAAAAAAAAV0b2tlbgAAAAAAABM=", "AAAAAQAAABpTb21lb25lIHRoZSB2YXVsdCBjYW4gcGF5LgAAAAAAAAAAAAVQYXllZQAAAAAAAAIAAAAAAAAABG5hbWUAAAAQAAAAAAAAAAZ3YWxsZXQAAAAAABM=", "AAAAAQAAAAAAAAAAAAAABVJ1bGVzAAAAAAAAAgAAADtIb3cgbWFueSBhbnN3ZXJzIG11c3QgbWF0Y2ggYmVmb3JlIHRoZSB2YXVsdCBkb2VzIGFueXRoaW5nLgAAAAAGbmVlZGVkAAAAAAAEAAAASkhvdyBsb25nLCBpbiBzZWNvbmRzLCBhIGRlY2lzaW9uIHdhaXRzIHdoZW4gc29tZXRoaW5nIGFib3V0IGl0IGlzIHVudXN1YWwuAAAAAAAEd2FpdAAAAAY=", "AAAAAgAAACRXaGF0IGEgc2lnbmVyIHdhbnRzIHRoZSB2YXVsdCB0byBkby4AAAAAAAAABkFjdGlvbgAAAAAAAgAAAAEAAAAAAAAAA1BheQAAAAABAAAH0AAAAAdQYXltZW50AAAAAAEAAAAAAAAABENhbGwAAAABAAAH0AAAAARDYWxs", "AAAAAQAAACRBIHNpZ25lcidzIGFuc3dlciBvbmNlIGl0IGlzIG9wZW5lZC4AAAAAAAAABkFuc3dlcgAAAAAAAwAAAAAAAAAGYWN0aW9uAAAAAAfQAAAABkFjdGlvbgAAAAAAO1JhbmRvbSwgc28gbm9ib2R5IGNhbiB3b3JrIG91dCBhIHNlYWxlZCBhbnN3ZXIgYnkgZ3Vlc3NpbmcuAAAAAAZzZWNyZXQAAAAAA+4AAAAQAAAAAAAAAAZzaWduZXIAAAAAABM=", "AAAAAQAAAChPbmUgb2YgdGhlIHBlb3BsZSB3aG8gY29udHJvbCB0aGUgdmF1bHQuAAAAAAAAAAZTaWduZXIAAAAAAAMAAAAAAAAAA2tleQAAAAfQAAAAA0tleQAAAAAAAAAABG5hbWUAAAAQAAAAREFza3MgcXVlc3Rpb25zIGFuZCBzdG9wcyBkZWNpc2lvbnMgd2l0aCB0aGlzIHdhbGxldCdzIGF1dGhvcmlzYXRpb24uAAAABndhbGxldAAAAAAAEw==", "AAAAAgAAAAAAAAAAAAAABlN0YXR1cwAAAAAABgAAAAAAAAAxVGFraW5nIGFuc3dlcnMsIG9yIHdhaXRpbmcgZm9yIHRoZW0gdG8gYmUgb3BlbmVkLgAAAAAAAAVBc2tlZAAAAAAAAAEAAACmRW5vdWdoIGFuc3dlcnMgbWF0Y2hlZCwgYnV0IHNvbWV0aGluZyB3YXMgdW51c3VhbC4gSG9sZHMgdGhlIHRpbWUgdGhlIHdhaXQgZW5kcy4gRnJvbSB0aGVuCm9uIGFueW9uZSBjYW4gcnVuIGl0LCBhbmQgdW50aWwgc29tZW9uZSBkb2VzLCBhbnkgc2lnbmVyIGNhbiBzdGlsbCBzdG9wIGl0LgAAAAAAB1dhaXRpbmcAAAAAAgAAB9AAAAAGQWN0aW9uAAAAAAAGAAAAAQAAACJJdCB3YXMgcGFpZCwgb3IgdGhlIGNhbGwgd2FzIG1hZGUuAAAAAAAERG9uZQAAAAEAAAfQAAAABkFjdGlvbgAAAAAAAAAAACdUb28gZmV3IGFuc3dlcnMgbWF0Y2hlZC4gTm90aGluZyBtb3ZlZC4AAAAAB05vTWF0Y2gAAAAAAQAAAFhBIHNpZ25lciBzdG9wcGVkIGl0IHdoaWxlIGl0IHdhaXRlZC4gSG9sZHMgd2hhdCB3YXMgc3RvcHBlZCwgYW5kIHdobyBkaWQuIE5vdGhpbmcgbW92ZWQuAAAAB1N0b3BwZWQAAAAAAgAAB9AAAAAGQWN0aW9uAAAAAAATAAAAAQAAAFFBIHNpZ25lciBnYXZlIHVwIG9uIGl0IGJlZm9yZSBhbnl0aGluZyB3YXMgZGVjaWRlZC4gSG9sZHMgd2hvIGRpZC4gTm90aGluZyBtb3ZlZC4AAAAAAAAJQWJhbmRvbmVkAAAAAAAAAQAAABM=", "AAAAAQAAAAAAAAAAAAAAB1BheW1lbnQAAAAAAwAAAB1JbiB0aGUgdG9rZW4ncyBzbWFsbGVzdCB1bml0LgAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAABWFzc2V0AAAAAAAAEAAAAAAAAAAFcGF5ZWUAAAAAAAAQ", "AAAAAQAAAB5BIGNvbnRyYWN0IHRoZSB2YXVsdCBjYW4gY2FsbC4AAAAAAAAAAAAJQ29udHJhY3QyAAAAAAAAAgAAAAAAAAAHYWRkcmVzcwAAAAATAAAAAAAAAARuYW1lAAAAEA==", "AAAAAQAAADJBbiBhc3NldCBhcyBpdCBpcyBnaXZlbiB3aGVuIHRoZSB2YXVsdCBpcyBjcmVhdGVkLgAAAAAAAAAAAAhOZXdBc3NldAAAAAIAAAAAAAAABGNvZGUAAAAQAAAAAAAAAAV0b2tlbgAAAAAAABM=", "AAAAAQAAAAAAAAAAAAAACFF1ZXN0aW9uAAAABgAAAD9UaGUgYW5zd2VycyBvcGVuZWQgc28gZmFyLCBrZXB0IGFzIHRoZSByZWNvcmQgb2Ygd2hvIHNhaWQgd2hhdC4AAAAAB2Fuc3dlcnMAAAAD6gAAB9AAAAAGQW5zd2VyAAAAAAAAAAAACGFza2VkX2J5AAAAEwAAAAAAAAACaWQAAAAAAAQAAABPV2hhdCB0aGUgcXVlc3Rpb24gaXMgYWJvdXQsIHN1Y2ggYXMgIkludm9pY2UgMTA0MiIuIE5ldmVyIGEgcGF5ZWUgb3IgYW4gYW1vdW50LgAAAAAFbGFiZWwAAAAAAAAQAAAALVdoZW4gdGhlIGFuc3dlcnMgb3BlbiwgaW4gc2Vjb25kcyBzaW5jZSAxOTcwLgAAAAAAAAhvcGVuc19hdAAAAAYAAAAAAAAABnN0YXR1cwAAAAAH0AAAAAZTdGF0dXMAAA==", "AAAAAQAAAAAAAAAAAAAACFNldHRpbmdzAAAABQAAAAAAAAAGYXNzZXRzAAAAAAPqAAAH0AAAAAVBc3NldAAAAAAAACZUaGUgb25seSBjb250cmFjdHMgdGhlIHZhdWx0IGNhbiBjYWxsLgAAAAAACWNvbnRyYWN0cwAAAAAAA+oAAAfQAAAACUNvbnRyYWN0MgAAAAAAADlXaGF0IHRoZSBzaWduZXJzIGNhbGwgdGhpcyB2YXVsdCwgc3VjaCBhcyAiU3R1ZGlvIG1vbmV5Ii4AAAAAAAAEbmFtZQAAABAAAAAAAAAABXJ1bGVzAAAAAAAH0AAAAAVSdWxlcwAAAAAAAAAAAAAHc2lnbmVycwAAAAPqAAAH0AAAAAZTaWduZXIAAA==", "AAAAAgAAADFBIHNpZ25hdHVyZSBvZiB0aGUgc2FtZSBraW5kIGFzIHRoZSBzaWduZXIncyBrZXkuAAAAAAAAAAAAAAlTaWduYXR1cmUAAAAAAAACAAAAAQAAAAAAAAAHRWQyNTUxOQAAAAABAAAD7gAAAEAAAAABAAAAI1RoZSBrZXkgaXRzZWxmLCBhbmQgd2hhdCBpdCBzaWduZWQuAAAAAAdNbERzYTY1AAAAAAIAAAPuAAAHoAAAA+4AAAzt", "AAAABAAAACZFdmVyeSB3YXkgdGhlIHZhdWx0IGNhbiByZWZ1c2UgYSBjYWxsLgAAAAAAAAAAAAVFcnJvcgAAAAAAACEAAAAnQSB2YXVsdCBuZWVkcyBiZXR3ZWVuIDMgYW5kIDE1IHNpZ25lcnMuAAAAABRXcm9uZ051bWJlck9mU2lnbmVycwAAAAEAAABdVGhlIG51bWJlciBuZWVkZWQgbXVzdCBiZSBhdCBsZWFzdCB0d28sIG92ZXIgaGFsZiBvZiB0aGUgc2lnbmVycywgYW5kIGZld2VyIHRoYW4gYWxsIG9mIHRoZW0uAAAAAAAAEVdyb25nTnVtYmVyTmVlZGVkAAAAAAAAAgAAADBUaGUgd2FpdCBtdXN0IGJlIGJldHdlZW4gb25lIG1pbnV0ZSBhbmQgMTQgZGF5cy4AAAAJV3JvbmdXYWl0AAAAAAAAAwAAAFxOYW1lcywgbGFiZWxzIGFuZCBjb2RlcyBtYXkgb25seSB1c2UgcGxhaW4gY2hhcmFjdGVycywgc28gYSBzaWduZWQgc2VudGVuY2UgaGFzIG9uZSBtZWFuaW5nLgAAAA5UZXh0Tm90QWxsb3dlZAAAAAAABAAAAFpBIG5hbWUsIGEgc2lnbmVyJ3Mgd2FsbGV0IG9yIGtleSwgb3IgdGhlIGFkZHJlc3Mgb2YgYW4gYXNzZXQgb3IgYSBjb250cmFjdCBpcyB0aGVyZSB0d2ljZS4AAAAAAAlEdXBsaWNhdGUAAAAAAAAFAAAASEEgdmF1bHQgbmVlZHMgYXQgbGVhc3Qgb25lIGFzc2V0LCBhbmQgZWFjaCBtYXkgaGF2ZSBhdCBtb3N0IDE4IGRlY2ltYWxzLgAAABFBc3NldE5vdFN1cHBvcnRlZAAAAAAAAAYAAAAfQSB2YXVsdCBjYW4ndCBiZSBpdHMgb3duIHBheWVlLgAAAAAPUGF5ZWVOb3RBbGxvd2VkAAAAAAcAAABMQSB2YXVsdCBuZWVkcyBhdCBsZWFzdCBvbmUgcGF5ZWUgb3IgY29udHJhY3QsIG9yIGl0IGNvdWxkIG5ldmVyIGRvIGFueXRoaW5nLgAAAAtOb3RoaW5nVG9EbwAAAAAIAAAAPUEgY29udHJhY3Qgb24gdGhlIGxpc3QgZG9lc24ndCBleGlzdCwgb3IgaXMgdGhlIHZhdWx0IGl0c2VsZi4AAAAAAAASQ29udHJhY3ROb3RBbGxvd2VkAAAAAAAJAAAAKE9ubHkgYSBzaWduZXIgb2YgdGhpcyB2YXVsdCBjYW4gZG8gdGhpcy4AAAAKTm90QVNpZ25lcgAAAAAAFAAAAD1BIHF1ZXN0aW9uIG11c3Qgb3BlbiBiZXR3ZWVuIG9uZSBtaW51dGUgYW5kIDE0IGRheXMgZnJvbSBub3cuAAAAAAAAEFdyb25nT3BlbmluZ1RpbWUAAAAVAAAAJlRoZXJlIGlzIG5vIHF1ZXN0aW9uIHdpdGggdGhpcyBudW1iZXIuAAAAAAAOTm9TdWNoUXVlc3Rpb24AAAAAABYAAAAqQW5zd2VycyBjbG9zZSAzMCBzZWNvbmRzIGJlZm9yZSB0aGV5IG9wZW4uAAAAAAANU2VhbGluZ0Nsb3NlZAAAAAAAABcAAAA9VGhpcyBzaWduZXIgaGFzIGFscmVhZHkgYW5zd2VyZWQuIEFuIGFuc3dlciBjYW4ndCBiZSBjaGFuZ2VkLgAAAAAAAA1BbHJlYWR5U2VhbGVkAAAAAAAAGAAAADJUaGUgbG9ja2VkIGNvcHkgb2YgYW4gYW5zd2VyIGlzIGVtcHR5IG9yIHRvbyBsb25nLgAAAAAAD1dyb25nTG9ja2VkU2l6ZQAAAAAZAAAAUlRoZSBzaWduYXR1cmUgd2FzIG1hZGUgd2l0aCBhbm90aGVyIGtleSB0aGFuIHRoZSBvbmUgdGhpcyBzaWduZXIgaGFzIGluIHRoZSB2YXVsdC4AAAAAAAhXcm9uZ0tleQAAABoAAAA9SXQgaXNuJ3QgdGltZSB0byBvcGVuIHRoZSBhbnN3ZXJzIHlldCwgb3IgdG8gZ2l2ZSB1cCBvbiB0aGVtLgAAAAAAAAhUb29FYXJseQAAACgAAAAnVGhpcyBxdWVzdGlvbiBoYXMgYWxyZWFkeSBiZWVuIGRlY2lkZWQuAAAAAA5BbHJlYWR5RGVjaWRlZAAAAAAAKQAAACpUaGUgc2FtZSBzaWduZXIncyBhbnN3ZXIgd2FzIHBhc3NlZCB0d2ljZS4AAAAAAA5BbnN3ZXJSZXBlYXRlZAAAAAAAKgAAADNUaGlzIHNpZ25lciBkaWRuJ3Qgc2VhbCBhbiBhbnN3ZXIgdG8gdGhpcyBxdWVzdGlvbi4AAAAADU5vdGhpbmdTZWFsZWQAAAAAAAArAAAALFRoZSBhbnN3ZXIgaXNuJ3QgdGhlIG9uZSB0aGlzIHNpZ25lciBzZWFsZWQuAAAAEE5vdFdoYXRXYXNTZWFsZWQAAAAsAAAAJFRoZSBwYXllZSBpc24ndCBpbiB0aGUgdmF1bHQncyBib29rLgAAAAxVbmtub3duUGF5ZWUAAAAtAAAAIlRoZSB2YXVsdCBkb2Vzbid0IGhvbGQgdGhpcyBhc3NldC4AAAAAAAxVbmtub3duQXNzZXQAAAAuAAAAIUFuIGFtb3VudCBtdXN0IGJlIG1vcmUgdGhhbiB6ZXJvLgAAAAAAAAtXcm9uZ0Ftb3VudAAAAAAvAAAAlVNvbWUgYW5zd2VycyBoYXZlbid0IGJlZW4gb3BlbmVkIHlldC4gRm9yIHRoZSBmaXJzdCB0ZW4gbWludXRlcyBhbGwgb2YgdGhlbSBhcmUgbmVlZGVkLCBhbmQKYWZ0ZXIgdGhhdCBvbmx5IHRob3NlIHRoYXQgY291bGQgc3RpbGwgY2hhbmdlIHRoZSByZXN1bHQuAAAAAAAADkFuc3dlcnNNaXNzaW5nAAAAAAAwAAAAUU5vYm9keSBvcGVuZWQgdGhpcyBxdWVzdGlvbiBpbiB0aW1lLiBOb3RoaW5nIG1vdmVkLCBhbmQgaXQgaGFzIHRvIGJlIGFza2VkIGFnYWluLgAAAAAAAAdUb29MYXRlAAAAADEAAAClVGhlIHRva2VuIHJlZnVzZWQgdGhlIHBheW1lbnQuIFRoZSB2YXVsdCBtYXkgbm90IGhvbGQgZW5vdWdoLCBvciB0aGUgcGF5ZWUgbWF5IG5vdCBiZSBhYmxlIHRvCnJlY2VpdmUgdGhpcyBhc3NldCB5ZXQuIE5vdGhpbmcgd2FzIHJlY29yZGVkLCBzbyBpdCBjYW4gYmUgdHJpZWQgYWdhaW4uAAAAAAAADVBheW1lbnRGYWlsZWQAAAAAAAAyAAAAJ1RoZSBjb250cmFjdCBpc24ndCBvbiB0aGUgdmF1bHQncyBsaXN0LgAAAAAPVW5rbm93bkNvbnRyYWN0AAAAADMAAABRVGhpcyBjYWxsIGNhbid0IGJlIHB1dCBpbnRvIHdvcmRzIGluIGZ1bGwsIHNvIG5vYm9keSBjb3VsZCBrbm93IHdoYXQgdGhleSBzaWduZWQuAAAAAAAACkNhbnRCZVNhaWQAAAAAADQAAABhVGhpcyB3b3VsZCBzcGVuZCBvbmUgb2YgdGhlIHZhdWx0J3MgYXNzZXRzIGJ5IGNhbGxpbmcgaXRzIHRva2VuLiBBIHBheW1lbnQgZG9lcyB0aGF0LCB0byBhCnBheWVlLgAAAAAAAApVc2VQYXltZW50AAAAAAA1AAAAf1RoZSBjb250cmFjdCByZWZ1c2VkIHRoZSBjYWxsLCBvciBpdCB0cmllZCB0byB0YWtlIG1vbmV5IHRoZSBjYWxsIGRvZXNuJ3QgbmFtZS4gTm90aGluZyB3YXMKcmVjb3JkZWQsIHNvIGl0IGNhbiBiZSB0cmllZCBhZ2Fpbi4AAAAACkNhbGxGYWlsZWQAAAAAADYAAAAlVGhlcmUgaXMgbm90aGluZyBoZXJlIHRvIHJ1biBvciBzdG9wLgAAAAAAAApOb3RXYWl0aW5nAAAAAAA8AAAAO1RoZSB3YWl0IGlzbid0IG92ZXIgeWV0LCBzbyBhbnkgc2lnbmVyIGNhbiBzdGlsbCBzdG9wIHRoaXMuAAAAAAxTdGlsbFdhaXRpbmcAAAA9", "AAAABQAAAAAAAAAAAAAABFBhaWQAAAABAAAABHBhaWQAAAAEAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAABAAAAAAAAAAVwYXllZQAAAAAAABAAAAAAAAAAAAAAAAVhc3NldAAAAAAAABAAAAAAAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAg==", "AAAABQAAAAAAAAAAAAAABUFza2VkAAAAAAAAAQAAAAVhc2tlZAAAAAAAAAQAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAAAAAAAAAAABWxhYmVsAAAAAAAAEAAAAAAAAAAAAAAACG9wZW5zX2F0AAAABgAAAAAAAAAC", "AAAABQAAAAAAAAAAAAAABkNhbGxlZAAAAAAAAQAAAAZjYWxsZWQAAAAAAAMAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAACGNvbnRyYWN0AAAAEAAAAAAAAAAAAAAACGZ1bmN0aW9uAAAAEQAAAAAAAAAC", "AAAABQAAAAAAAAAAAAAABlNlYWxlZAAAAAAAAQAAAAZzZWFsZWQAAAAAAAMAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAEAAAAAAAAABGhhc2gAAAPuAAAAIAAAAAAAAAAC", "AAAABQAAAAAAAAAAAAAAB05vTWF0Y2gAAAAAAQAAAAhub19tYXRjaAAAAAEAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAC", "AAAABQAAAAAAAAAAAAAAB1N0b3BwZWQAAAAAAQAAAAdzdG9wcGVkAAAAAAIAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAEAAAAC", "AAAABQAAAAAAAAAAAAAAB1dhaXRpbmcAAAAAAQAAAAd3YWl0aW5nAAAAAAIAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABXVudGlsAAAAAAAABgAAAAAAAAAC"]),
      options
    );
  }

   static deploy<T = Client>(args: { name: string; signers: Array<Signer>; rules: Rules; assets: Array<NewAsset>; payees: Array<Payee>; contracts: Array<Contract2> }, options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(args, options);
  }
  public readonly fromJson = {
    ask : this.txFromJson<Result<number, Error>>,  run : this.txFromJson<Result<Status, Error>>,  open : this.txFromJson<Result<Status, Error>>,  seal : this.txFromJson<Result<null, Error>>,  stop : this.txFromJson<Result<null, Error>>,  latest : this.txFromJson<number>,  payees : this.txFromJson<Array<Payee>>,  sealed : this.txFromJson<Seal | null>,  version : this.txFromJson<string>,  question : this.txFromJson<Result<Question, Error>>,  settings : this.txFromJson<Settings>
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