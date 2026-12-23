/** What Stellar's own library leaves to us while the network is crowded. */
import { Address, rpc, SorobanDataBuilder, Transaction, xdr } from "@stellar/stellar-sdk";

/** What a server answers when too many others are asking it for test runs. */
const BUSY = -32_004;
const ATTEMPTS = 5;

/** A connection to Stellar that asks for a test run again if the server is too busy for it. */
export class PatientServer extends rpc.Server {
  readonly #pause: number;

  /** `pause` is how long it waits before it asks again, in milliseconds. */
  constructor(url: string, options?: rpc.Server.Options, pause = 1_000) {
    super(url, options);
    this.#pause = pause;
  }

  override async simulateTransaction(
    ...call: Parameters<rpc.Server["simulateTransaction"]>
  ): Promise<rpc.Api.SimulateTransactionResponse> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await super.simulateTransaction(...call);
      } catch (error) {
        if ((error as { code?: unknown }).code !== BUSY || attempt === ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, this.#pause));
      }
    }
  }
}

/**
 * Adds what a test run found out to a call: what it reads and writes, what that costs, and what has to
 * be approved.
 *
 * The result only offers a fee for being included. A transaction can't offer more than 429 XLM, and
 * storage can cost more than that while the network is full, so another transaction has to pay for it.
 */
export function completeCall(
  draft: Transaction,
  { result, ...trial }: rpc.Api.SimulateTransactionSuccessResponse,
): Transaction {
  const resources = trial.transactionData.build();
  // The library adds the cost to the fee, and refuses if that is too much to write down.
  const free = new SorobanDataBuilder(resources).setResourceFee(0);
  const envelope = rpc
    .assembleTransaction(draft, { ...trial, ...(result && { result }), transactionData: free })
    .build()
    .toEnvelope();
  if (envelope.type !== "envelopeTypeTx") throw new Error("This isn't an ordinary transaction.");
  const tx = new xdr.Transaction({
    ...envelope.value.tx,
    ext: xdr.TransactionExt.sorobanData(resources),
  });
  return new Transaction(
    xdr.TransactionEnvelope.envelopeTypeTx(new xdr.TransactionV1Envelope({ tx, signatures: [] })),
    draft.networkPassphrase,
  );
}

/**
 * What went wrong first in a refused test run, and in which contract. The errors after it only pass
 * it on.
 */
export function firstError(
  events: readonly xdr.DiagnosticEvent[],
): { error: xdr.ScError; at: string | null } | null {
  for (const { event } of events) {
    const [kind, what] = event.body.value.topics;
    if (kind?.type !== "scvSymbol" || kind.sym.toString() !== "error") continue;
    if (what?.type !== "scvError") continue;
    const at = event.contractId;
    return { error: what.error, at: at && Address.contract(at.value).toString() };
  }
  return null;
}
