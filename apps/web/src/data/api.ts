import {
  ASSETS,
  type AttackRequest,
  type CallReply,
  type CallRequest,
  checkTerms,
  type ErrorReply,
  type GameView,
  type JoinRequest,
  type RemindersRequest,
  type SetupReply,
  type SettingsView,
  type SetupTerms,
  type SetupView,
  type VaultView,
  type WalletView,
} from "@lionmouth/shared";

import { learnTime } from "./time.ts";

/** The backend said no, or couldn't be reached. The message is written for people. */
export class ApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** The backend serves the app itself, unless the app was built to be hosted somewhere else. */
export const API = `${import.meta.env.VITE_API_URL ?? ""}/api`;

const OFFLINE = "Lionmouth's server can't be reached. Check your connection and try again.";

let isFirst = true;

/**
 * How many seconds a reply has been waiting for the app. The page itself asks for what the app needs
 * first (see `askAhead` in `apps/api/src/http/web.ts`), so that can be here before the app is.
 */
function ageOf(url: string): number {
  if (!isFirst) return 0;
  isFirst = false;
  const loaded = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const early = loaded.find(({ name }) => name.endsWith(url));
  return early ? (performance.now() - early.responseEnd) / 1000 : 0;
}

async function call<T>(method: string, path: string, body?: unknown, code?: string): Promise<T> {
  const reply = await request(method, path, body, code);
  if (reply.status === 204) return undefined as T;
  const said: unknown = await reply.json().catch(() => null);
  if (said === null) throw new ApiError("Offline", OFFLINE);
  return said as T;
}

/** Throws unless the backend did what it was asked. */
async function request(
  method: string,
  path: string,
  body?: unknown,
  code?: string,
): Promise<Response> {
  const url = `${API}${path}`;
  const age = ageOf(url);
  const reply = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(code && { Authorization: `Bearer ${code}` }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  }).catch(() => {
    throw new ApiError("Offline", OFFLINE);
  });
  learnTime(Date.parse(reply.headers.get("Date") ?? "") / 1000, age);
  if (reply.ok) return reply;
  const { error } = ((await reply.json().catch(() => null)) ?? {}) as Partial<ErrorReply>;
  throw new ApiError(error?.code ?? "Offline", error?.message ?? OFFLINE);
}

/** Why a vault can't be the one that was asked for, or null if it can. */
export function flawIn(id: string, vault: VaultView): string | null {
  if (vault.id !== id) {
    return "Lionmouth's server answered with a different multisig. Don't sign anything for now.";
  }
  const isReal = ({ code, token, decimals }: VaultView["assets"][number]) =>
    ASSETS.some((a) => a.code === code && a.token === token && a.decimals === decimals);
  return vault.assets.every(isReal)
    ? null
    : "This multisig holds an asset that isn't the real one, so don't use it.";
}

function checkVault(id: string, vault: VaultView): VaultView {
  const flaw = flawIn(id, vault);
  if (flaw) throw new ApiError("WrongVault", flaw);
  return vault;
}

/** An invite is signed as it stands, so one that contradicts itself must not be shown at all. */
function checkSetup(id: string, setup: SetupView): SetupView {
  const { terms, seats } = setup;
  const fits =
    setup.id === id &&
    checkTerms(terms) === null &&
    seats.length === terms.signers.length &&
    terms.signers.every(({ name, wallet }, i) => {
      const seat = seats[i]!;
      return seat.name === name && (!wallet || !seat.wallet || seat.wallet === wallet);
    });
  if (!fits) throw new ApiError("WrongSetup", "This invite is broken. Don't sign it.");
  return setup;
}

/** Everything the app asks the backend. None of it is trusted with a key or an unlocked answer. */
export const api = {
  settings: () => call<SettingsView>("GET", "/settings"),
  vault: async (id: string) => checkVault(id, await call("GET", `/vaults/${id}`)),
  send: async (id: string, request: CallRequest) => {
    const reply = await call<CallReply>("POST", `/vaults/${id}/calls`, request);
    return { ...reply, vault: checkVault(id, reply.vault) };
  },
  /** Everything the vault was ever asked, as a table for a spreadsheet. */
  records: async (id: string) => (await request("GET", `/vaults/${id}/records`)).text(),
  wallet: (address: string) => call<WalletView>("GET", `/wallets/${address}/vaults`),
  propose: (terms: SetupTerms) => call<SetupReply>("POST", "/setups", { terms }),
  setup: async (id: string) => checkSetup(id, await call("GET", `/setups/${id}`)),
  join: async (id: string, request: JoinRequest) =>
    checkSetup(id, await call("POST", `/setups/${id}/seats`, request)),
  freeSeat: async (id: string, seat: number, code: string) =>
    checkSetup(id, await call("DELETE", `/setups/${id}/seats/${seat}`, undefined, code)),
  cancel: (id: string, code: string) => call<void>("DELETE", `/setups/${id}`, undefined, code),
  create: async (id: string, code: string) =>
    checkSetup(id, await call("POST", `/setups/${id}/vault`, undefined, code)),
  remind: (request: RemindersRequest) => call<void>("PUT", "/reminders", request),
  startGame: () => call<GameView>("POST", "/thief"),
  game: (id: string) => call<GameView>("GET", `/thief/${id}`),
  attack: (id: string, request: AttackRequest) =>
    call<GameView>("POST", `/thief/${id}/attacks`, request),
};
