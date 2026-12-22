import {Error, Answer, Status, Payee, Seal, Question, Settings, Signer, Rules, NewAsset, ContractEvent} from './types.js';
import {Result, Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address, xdr} from '@stellar/stellar-sdk';

export interface Client {
  /**
   * Opens a question, such as "Invoice 1042", and returns its number. The label never says who
   * to pay or how much, so there is nothing for the other signers to wave through.
   */
  ask(args: { signer: string | Address; label: string; opens_at: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<number, Error>>>;
  /**
   * Opens the answers once their time has come, and pays if they match.
   */
  open(args: { question: number; answers: Array<Answer> }, options?: MethodOptions): Promise<AssembledTransaction<Result<Status, Error>>>;
  /**
   * Stores a signer's sealed answer. Each signer has one, and it can't be changed.
   */
  seal(args: { question: number; signer: string | Address; hash: Uint8Array; signature: Uint8Array; locked: Uint8Array }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, Error>>>;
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
      new Spec(["AAAAAAAAAKlPcGVucyBhIHF1ZXN0aW9uLCBzdWNoIGFzICJJbnZvaWNlIDEwNDIiLCBhbmQgcmV0dXJucyBpdHMgbnVtYmVyLiBUaGUgbGFiZWwgbmV2ZXIgc2F5cyB3aG8KdG8gcGF5IG9yIGhvdyBtdWNoLCBzbyB0aGVyZSBpcyBub3RoaW5nIGZvciB0aGUgb3RoZXIgc2lnbmVycyB0byB3YXZlIHRocm91Z2guAAAAAAAAA2FzawAAAAADAAAAAAAAAAZzaWduZXIAAAAAABMAAAAAAAAABWxhYmVsAAAAAAAAEAAAAAAAAAAIb3BlbnNfYXQAAAAGAAAAAQAAA+kAAAAEAAAH0AAAAAVFcnJvcgAAAA==", "AAAAAAAAAENPcGVucyB0aGUgYW5zd2VycyBvbmNlIHRoZWlyIHRpbWUgaGFzIGNvbWUsIGFuZCBwYXlzIGlmIHRoZXkgbWF0Y2guAAAAAARvcGVuAAAAAgAAAAAAAAAIcXVlc3Rpb24AAAAEAAAAAAAAAAdhbnN3ZXJzAAAAA+oAAAfQAAAABkFuc3dlcgAAAAAAAQAAA+kAAAfQAAAABlN0YXR1cwAAAAAH0AAAAAVFcnJvcgAAAA==", "AAAAAAAAAE5TdG9yZXMgYSBzaWduZXIncyBzZWFsZWQgYW5zd2VyLiBFYWNoIHNpZ25lciBoYXMgb25lLCBhbmQgaXQgY2FuJ3QgYmUgY2hhbmdlZC4AAAAAAARzZWFsAAAABQAAAAAAAAAIcXVlc3Rpb24AAAAEAAAAAAAAAAZzaWduZXIAAAAAABMAAAAAAAAABGhhc2gAAAPuAAAAIAAAAAAAAAAJc2lnbmF0dXJlAAAAAAAD7gAAAEAAAAAAAAAABmxvY2tlZAAAAAAADgAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=", "AAAAAAAAAEFUaGUgbnVtYmVyIG9mIHRoZSBuZXdlc3QgcXVlc3Rpb24uIFF1ZXN0aW9ucyBhcmUgbnVtYmVyZWQgZnJvbSAxLgAAAAAAAAZsYXRlc3QAAAAAAAAAAAABAAAABA==", "AAAAAAAAAAAAAAAGcGF5ZWVzAAAAAAAAAAAAAQAAA+oAAAfQAAAABVBheWVlAAAA", "AAAAAAAAAEdBIHNpZ25lcidzIHNlYWxlZCBhbnN3ZXIsIGlmIHRoZXkgaGF2ZSBnaXZlbiBvbmUgYW5kIGl0IGhhc24ndCBleHBpcmVkLgAAAAAGc2VhbGVkAAAAAAACAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAEAAAPoAAAH0AAAAARTZWFs", "AAAAAAAAAFBUaGUgcmVsZWFzZSB0aGlzIHZhdWx0IHJ1bnMsIHNvIGFueW9uZSBjYW4gY29tcGFyZSBpdCB3aXRoIHRoZSBwdWJsaXNoZWQgc291cmNlLgAAAAd2ZXJzaW9uAAAAAAAAAAABAAAAEA==", "AAAAAAAAAAAAAAAIcXVlc3Rpb24AAAABAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAABAAAD6QAAB9AAAAAIUXVlc3Rpb24AAAfQAAAABUVycm9yAAAA", "AAAAAAAAAAAAAAAIc2V0dGluZ3MAAAAAAAAAAQAAB9AAAAAIU2V0dGluZ3M=", "AAAAAAAAALdDcmVhdGVzIGEgdmF1bHQuIFdob2V2ZXIgY3JlYXRlcyBpdCBnZXRzIG5vIHNwZWNpYWwgcmlnaHRzIG92ZXIgaXQuCgpUaGUgc3RhcnRpbmcgcGF5ZWVzIGFyZSB0aGUgb25seSB3YWxsZXRzIGV2ZXIgdHlwZWQgaW4sIHNvIHRoZSBzaWduZXJzIHNob3VsZCBjaGVjayB0aGVtCmJlZm9yZSBhbnkgbW9uZXkgZ29lcyBpbi4AAAAADV9fY29uc3RydWN0b3IAAAAAAAAEAAAAAAAAAAdzaWduZXJzAAAAA+oAAAfQAAAABlNpZ25lcgAAAAAAAAAAAAVydWxlcwAAAAAAB9AAAAAFUnVsZXMAAAAAAAAAAAAABmFzc2V0cwAAAAAD6gAAB9AAAAAITmV3QXNzZXQAAAAAAAAABnBheWVlcwAAAAAD6gAAB9AAAAAFUGF5ZWUAAAAAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA", "AAAAAQAAACZBIHNpZ25lcidzIGFuc3dlciBiZWZvcmUgaXQgaXMgb3BlbmVkLgAAAAAAAAAAAARTZWFsAAAAAgAAAEdTSEEtMjU2IG9mIHRoZSBzZW50ZW5jZSB0aGUgc2lnbmVyIHNpZ25lZCwgcHJlZml4ZWQgYXMgU0VQLTUzIHJlcXVpcmVzLgAAAAAEaGFzaAAAA+4AAAAgAAAAV1RoZSBhbnN3ZXIsIGVuY3J5cHRlZCB1bnRpbCB0aGUgcXVlc3Rpb24gb3BlbnMuIFRoZSB2YXVsdCBzdG9yZXMgaXQgYW5kIG5ldmVyIHJlYWRzIGl0LgAAAAAGbG9ja2VkAAAAAAAO", "AAAAAQAAAAAAAAAAAAAABUFzc2V0AAAAAAAAAwAAAAAAAAAEY29kZQAAABAAAAArUmVhZCBmcm9tIHRoZSB0b2tlbiBpdHNlbGYsIG5ldmVyIHR5cGVkIGluLgAAAAAIZGVjaW1hbHMAAAAEAAAAAAAAAAV0b2tlbgAAAAAAABM=", "AAAAAQAAABpTb21lb25lIHRoZSB2YXVsdCBjYW4gcGF5LgAAAAAAAAAAAAVQYXllZQAAAAAAAAIAAAAAAAAABG5hbWUAAAAQAAAAAAAAAAZ3YWxsZXQAAAAAABM=", "AAAAAQAAAAAAAAAAAAAABVJ1bGVzAAAAAAAAAgAAAC9Ib3cgbWFueSBhbnN3ZXJzIG11c3QgbWF0Y2ggYmVmb3JlIG1vbmV5IG1vdmVzLgAAAAAGbmVlZGVkAAAAAAAEAAAASkhvdyBsb25nLCBpbiBzZWNvbmRzLCBhIGRlY2lzaW9uIHdhaXRzIHdoZW4gc29tZXRoaW5nIGFib3V0IGl0IGlzIHVudXN1YWwuAAAAAAAEd2FpdAAAAAY=", "AAAAAgAAACRXaGF0IGEgc2lnbmVyIHdhbnRzIHRoZSB2YXVsdCB0byBkby4AAAAAAAAABkFjdGlvbgAAAAAAAQAAAAEAAAAAAAAAA1BheQAAAAABAAAH0AAAAAdQYXltZW50AA==", "AAAAAQAAACRBIHNpZ25lcidzIGFuc3dlciBvbmNlIGl0IGlzIG9wZW5lZC4AAAAAAAAABkFuc3dlcgAAAAAAAwAAAAAAAAAGYWN0aW9uAAAAAAfQAAAABkFjdGlvbgAAAAAAO1JhbmRvbSwgc28gbm9ib2R5IGNhbiB3b3JrIG91dCBhIHNlYWxlZCBhbnN3ZXIgYnkgZ3Vlc3NpbmcuAAAAAAZzZWNyZXQAAAAAA+4AAAAQAAAAAAAAAAZzaWduZXIAAAAAABM=", "AAAAAQAAAChPbmUgb2YgdGhlIHBlb3BsZSB3aG8gY29udHJvbCB0aGUgdmF1bHQuAAAAAAAAAAZTaWduZXIAAAAAAAMAAACLQ2hlY2tzIHRoZSBzZW50ZW5jZXMgdGhleSBzaWduLiBHaXZlbiBzZXBhcmF0ZWx5IGJlY2F1c2UgYW4gYWNjb3VudCdzIG93biBrZXkgY2FuIGJlCnN3aXRjaGVkIG9mZiwgc28gaXQgY2FuJ3QgYmUgYXNzdW1lZCBmcm9tIHRoZSBhZGRyZXNzLgAAAAADa2V5AAAAA+4AAAAgAAAAAAAAAARuYW1lAAAAEAAAADBBc2tzIHF1ZXN0aW9ucyB3aXRoIHRoaXMgd2FsbGV0J3MgYXV0aG9yaXNhdGlvbi4AAAAGd2FsbGV0AAAAAAAT", "AAAAAgAAAAAAAAAAAAAABlN0YXR1cwAAAAAABAAAAAAAAAAxVGFraW5nIGFuc3dlcnMsIG9yIHdhaXRpbmcgZm9yIHRoZW0gdG8gYmUgb3BlbmVkLgAAAAAAAAVBc2tlZAAAAAAAAAEAAABQRW5vdWdoIGFuc3dlcnMgbWF0Y2hlZCwgYnV0IHNvbWV0aGluZyB3YXMgdW51c3VhbC4gSG9sZHMgdGhlIHRpbWUgdGhlIHdhaXQgZW5kcy4AAAAHV2FpdGluZwAAAAACAAAH0AAAAAZBY3Rpb24AAAAAAAYAAAABAAAAAAAAAARQYWlkAAAAAQAAB9AAAAAHUGF5bWVudAAAAAAAAAAAJ1RvbyBmZXcgYW5zd2VycyBtYXRjaGVkLiBOb3RoaW5nIG1vdmVkLgAAAAAHTm9NYXRjaAA=", "AAAAAQAAAAAAAAAAAAAAB1BheW1lbnQAAAAAAwAAAB1JbiB0aGUgdG9rZW4ncyBzbWFsbGVzdCB1bml0LgAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAABWFzc2V0AAAAAAAAEAAAAAAAAAAFcGF5ZWUAAAAAAAAQ", "AAAAAQAAADJBbiBhc3NldCBhcyBpdCBpcyBnaXZlbiB3aGVuIHRoZSB2YXVsdCBpcyBjcmVhdGVkLgAAAAAAAAAAAAhOZXdBc3NldAAAAAIAAAAAAAAABGNvZGUAAAAQAAAAAAAAAAV0b2tlbgAAAAAAABM=", "AAAAAQAAAAAAAAAAAAAACFF1ZXN0aW9uAAAABgAAAD9UaGUgYW5zd2VycyBvcGVuZWQgc28gZmFyLCBrZXB0IGFzIHRoZSByZWNvcmQgb2Ygd2hvIHNhaWQgd2hhdC4AAAAAB2Fuc3dlcnMAAAAD6gAAB9AAAAAGQW5zd2VyAAAAAAAAAAAACGFza2VkX2J5AAAAEwAAAAAAAAACaWQAAAAAAAQAAABPV2hhdCB0aGUgcXVlc3Rpb24gaXMgYWJvdXQsIHN1Y2ggYXMgIkludm9pY2UgMTA0MiIuIE5ldmVyIGEgcGF5ZWUgb3IgYW4gYW1vdW50LgAAAAAFbGFiZWwAAAAAAAAQAAAALVdoZW4gdGhlIGFuc3dlcnMgb3BlbiwgaW4gc2Vjb25kcyBzaW5jZSAxOTcwLgAAAAAAAAhvcGVuc19hdAAAAAYAAAAAAAAABnN0YXR1cwAAAAAH0AAAAAZTdGF0dXMAAA==", "AAAAAQAAAAAAAAAAAAAACFNldHRpbmdzAAAAAwAAAAAAAAAGYXNzZXRzAAAAAAPqAAAH0AAAAAVBc3NldAAAAAAAAAAAAAAFcnVsZXMAAAAAAAfQAAAABVJ1bGVzAAAAAAAAAAAAAAdzaWduZXJzAAAAA+oAAAfQAAAABlNpZ25lcgAA", "AAAABAAAACZFdmVyeSB3YXkgdGhlIHZhdWx0IGNhbiByZWZ1c2UgYSBjYWxsLgAAAAAAAAAAAAVFcnJvcgAAAAAAABgAAAAnQSB2YXVsdCBuZWVkcyBiZXR3ZWVuIDMgYW5kIDE1IHNpZ25lcnMuAAAAABRXcm9uZ051bWJlck9mU2lnbmVycwAAAAEAAABdVGhlIG51bWJlciBuZWVkZWQgbXVzdCBiZSBhdCBsZWFzdCB0d28sIG92ZXIgaGFsZiBvZiB0aGUgc2lnbmVycywgYW5kIGZld2VyIHRoYW4gYWxsIG9mIHRoZW0uAAAAAAAAEVdyb25nTnVtYmVyTmVlZGVkAAAAAAAAAgAAADBUaGUgd2FpdCBtdXN0IGJlIGJldHdlZW4gb25lIG1pbnV0ZSBhbmQgMTQgZGF5cy4AAAAJV3JvbmdXYWl0AAAAAAAAAwAAAFxOYW1lcywgbGFiZWxzIGFuZCBjb2RlcyBtYXkgb25seSB1c2UgcGxhaW4gY2hhcmFjdGVycywgc28gYSBzaWduZWQgc2VudGVuY2UgaGFzIG9uZSBtZWFuaW5nLgAAAA5UZXh0Tm90QWxsb3dlZAAAAAAABAAAAFNUd28gc2lnbmVycywgYXNzZXRzIG9yIHBheWVlcyBzaGFyZSBhIG5hbWUsIG9yIHR3byBzaWduZXJzIHNoYXJlIGEgd2FsbGV0IG9yIGEga2V5LgAAAAAJRHVwbGljYXRlAAAAAAAABQAAAEhBIHZhdWx0IG5lZWRzIGF0IGxlYXN0IG9uZSBhc3NldCwgYW5kIGVhY2ggbWF5IGhhdmUgYXQgbW9zdCAxOCBkZWNpbWFscy4AAAARQXNzZXROb3RTdXBwb3J0ZWQAAAAAAAAGAAAAH0EgdmF1bHQgY2FuJ3QgYmUgaXRzIG93biBwYXllZS4AAAAAD1BheWVlTm90QWxsb3dlZAAAAAAHAAAAKE9ubHkgYSBzaWduZXIgb2YgdGhpcyB2YXVsdCBjYW4gZG8gdGhpcy4AAAAKTm90QVNpZ25lcgAAAAAAFAAAAD1BIHF1ZXN0aW9uIG11c3Qgb3BlbiBiZXR3ZWVuIG9uZSBtaW51dGUgYW5kIDE0IGRheXMgZnJvbSBub3cuAAAAAAAAEFdyb25nT3BlbmluZ1RpbWUAAAAVAAAAJlRoZXJlIGlzIG5vIHF1ZXN0aW9uIHdpdGggdGhpcyBudW1iZXIuAAAAAAAOTm9TdWNoUXVlc3Rpb24AAAAAABYAAAAqQW5zd2VycyBjbG9zZSAzMCBzZWNvbmRzIGJlZm9yZSB0aGV5IG9wZW4uAAAAAAANU2VhbGluZ0Nsb3NlZAAAAAAAABcAAAA9VGhpcyBzaWduZXIgaGFzIGFscmVhZHkgYW5zd2VyZWQuIEFuIGFuc3dlciBjYW4ndCBiZSBjaGFuZ2VkLgAAAAAAAA1BbHJlYWR5U2VhbGVkAAAAAAAAGAAAADJUaGUgbG9ja2VkIGNvcHkgb2YgYW4gYW5zd2VyIGlzIGVtcHR5IG9yIHRvbyBsb25nLgAAAAAAD1dyb25nTG9ja2VkU2l6ZQAAAAAZAAAAJkl0IGlzbid0IHRpbWUgdG8gb3BlbiB0aGUgYW5zd2VycyB5ZXQuAAAAAAAIVG9vRWFybHkAAAAoAAAAJ1RoaXMgcXVlc3Rpb24gaGFzIGFscmVhZHkgYmVlbiBkZWNpZGVkLgAAAAAOQWxyZWFkeURlY2lkZWQAAAAAACkAAAAqVGhlIHNhbWUgc2lnbmVyJ3MgYW5zd2VyIHdhcyBwYXNzZWQgdHdpY2UuAAAAAAAOQW5zd2VyUmVwZWF0ZWQAAAAAACoAAAAzVGhpcyBzaWduZXIgZGlkbid0IHNlYWwgYW4gYW5zd2VyIHRvIHRoaXMgcXVlc3Rpb24uAAAAAA1Ob3RoaW5nU2VhbGVkAAAAAAAAKwAAACxUaGUgYW5zd2VyIGlzbid0IHRoZSBvbmUgdGhpcyBzaWduZXIgc2VhbGVkLgAAABBOb3RXaGF0V2FzU2VhbGVkAAAALAAAACRUaGUgcGF5ZWUgaXNuJ3QgaW4gdGhlIHZhdWx0J3MgYm9vay4AAAAMVW5rbm93blBheWVlAAAALQAAACJUaGUgdmF1bHQgZG9lc24ndCBob2xkIHRoaXMgYXNzZXQuAAAAAAAMVW5rbm93bkFzc2V0AAAALgAAACFBbiBhbW91bnQgbXVzdCBiZSBtb3JlIHRoYW4gemVyby4AAAAAAAALV3JvbmdBbW91bnQAAAAALwAAAE1Tb21lIGFuc3dlcnMgaGF2ZW4ndCBiZWVuIG9wZW5lZCB5ZXQsIGFuZCB0aGV5IGNvdWxkIHN0aWxsIGNoYW5nZSB0aGUgcmVzdWx0LgAAAAAAAA5BbnN3ZXJzTWlzc2luZwAAAAAAMAAAAFFOb2JvZHkgb3BlbmVkIHRoaXMgcXVlc3Rpb24gaW4gdGltZS4gTm90aGluZyBtb3ZlZCwgYW5kIGl0IGhhcyB0byBiZSBhc2tlZCBhZ2Fpbi4AAAAAAAAHVG9vTGF0ZQAAAAAxAAAApVRoZSB0b2tlbiByZWZ1c2VkIHRoZSBwYXltZW50LiBUaGUgdmF1bHQgbWF5IG5vdCBob2xkIGVub3VnaCwgb3IgdGhlIHBheWVlIG1heSBub3QgYmUgYWJsZSB0bwpyZWNlaXZlIHRoaXMgYXNzZXQgeWV0LiBOb3RoaW5nIHdhcyByZWNvcmRlZCwgc28gaXQgY2FuIGJlIHRyaWVkIGFnYWluLgAAAAAAAA1QYXltZW50RmFpbGVkAAAAAAAAMg==", "AAAABQAAAAAAAAAAAAAABFBhaWQAAAABAAAABHBhaWQAAAAEAAAAAAAAAAhxdWVzdGlvbgAAAAQAAAABAAAAAAAAAAVwYXllZQAAAAAAABAAAAAAAAAAAAAAAAVhc3NldAAAAAAAABAAAAAAAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAg==", "AAAABQAAAAAAAAAAAAAABUFza2VkAAAAAAAAAQAAAAVhc2tlZAAAAAAAAAQAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAAAAAAAAAAABWxhYmVsAAAAAAAAEAAAAAAAAAAAAAAACG9wZW5zX2F0AAAABgAAAAAAAAAC", "AAAABQAAAAAAAAAAAAAABlNlYWxlZAAAAAAAAQAAAAZzZWFsZWQAAAAAAAMAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAEAAAAAAAAABGhhc2gAAAPuAAAAIAAAAAAAAAAC", "AAAABQAAAAAAAAAAAAAAB05vTWF0Y2gAAAAAAQAAAAhub19tYXRjaAAAAAEAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAC", "AAAABQAAAAAAAAAAAAAAB1dhaXRpbmcAAAAAAQAAAAd3YWl0aW5nAAAAAAIAAAAAAAAACHF1ZXN0aW9uAAAABAAAAAEAAAAAAAAABXVudGlsAAAAAAAABgAAAAAAAAAC"]),
      options
    );
  }

   static deploy<T = Client>(args: { signers: Array<Signer>; rules: Rules; assets: Array<NewAsset>; payees: Array<Payee> }, options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(args, options);
  }
  public readonly fromJson = {
    ask : this.txFromJson<Result<number, Error>>,  open : this.txFromJson<Result<Status, Error>>,  seal : this.txFromJson<Result<null, Error>>,  latest : this.txFromJson<number>,  payees : this.txFromJson<Array<Payee>>,  sealed : this.txFromJson<Seal | null>,  version : this.txFromJson<string>,  question : this.txFromJson<Result<Question, Error>>,  settings : this.txFromJson<Settings>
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
   * Build a topics filter row for the "Waiting" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  waitingEventFilter(topicValues?: { question?: number }): string[] {
    return this.spec.eventTopicFilter("Waiting", topicValues);
  }
}