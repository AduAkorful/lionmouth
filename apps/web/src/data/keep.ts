/**
 * What this browser remembers. None of it is needed to reach a vault: that only takes a wallet.
 */
import { sayAction, type SealedAnswer, type Settings } from "@lionmouth/shared";

import { toHex } from "./hex.ts";

const PREFIX = "lionmouth.";

function read<T>(key: string, otherwise: T): T {
  try {
    const text = localStorage.getItem(PREFIX + key);
    return text === null ? otherwise : (JSON.parse(text) as T);
  } catch {
    return otherwise;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // A full or blocked storage costs a convenience, never any money.
  }
}

/** A vault being set up that was started or opened in this browser. */
export interface KeptSetup {
  id: string;
  name: string;
  /** Only the browser that started it has this. */
  ownerCode: string | null;
}

export const setups = {
  all: () => read<KeptSetup[]>("setups", []),
  find: (id: string) => setups.all().find((setup) => setup.id === id) ?? null,
  keep: (setup: KeptSetup) => {
    const others = setups.all().filter(({ id }) => id !== setup.id);
    const ownerCode = setup.ownerCode ?? setups.find(setup.id)?.ownerCode ?? null;
    write("setups", [{ ...setup, ownerCode }, ...others]);
  },
  forget: (id: string) =>
    write(
      "setups",
      setups.all().filter((setup) => setup.id !== id),
    ),
};

/** A signer's own answer, so they can see what they wrote before it opens. */
export interface KeptAnswer {
  /** In the words they signed, such as "pay Acme 5,000 USDC". */
  says: string;
  /** In hex. It tells whether this is the answer the vault holds. */
  hash: string;
}

/** Also where the answer is kept while it is being written. */
export const answerKey = (vault: string, question: number, signer: string) =>
  `answer.${vault}.${question}.${signer}`;

export const answers = {
  find: (vault: string, question: number, signer: string) =>
    read<KeptAnswer | null>(answerKey(vault, question, signer), null),
  keep: (
    vault: string,
    question: number,
    { answer, hash }: SealedAnswer,
    { assets }: Pick<Settings, "assets">,
  ) =>
    write(answerKey(vault, question, answer.signer), {
      says: sayAction(answer.action, assets),
      hash: toHex(hash),
    } satisfies KeptAnswer),
};

/** Which wallets this device has reminders on for. The server has the same list. */
interface KeptReminders {
  wallets: string[];
  /** Where the server reaches this browser, and when it was last told so. */
  endpoint: string | null;
  at: number;
}

export const reminded = {
  all: () => read<KeptReminders>("reminders", { wallets: [], endpoint: null, at: 0 }),
  keep: (reminders: KeptReminders) => write("reminders", reminders),
};

/** A payee made up by someone trying a vault alone, so that all the signers they play name the same. */
export const standIns = {
  find: (vault: string) =>
    read<{ name: string; address: string } | null>(`stand-in.${vault}`, null),
  keep: (vault: string, payee: { name: string; address: string }) =>
    write(`stand-in.${vault}`, payee),
};

/** The most false and real bills someone told apart in a row, for practice. */
export const practice = {
  best: () => read<number>("practice", 0),
  keep: (best: number) => write("practice", best),
};

/** Something typed into a form, kept until the tab is closed. */
export const draft = {
  read<T>(key: string, otherwise: T): T {
    try {
      const text = sessionStorage.getItem(PREFIX + key);
      return text === null ? otherwise : (JSON.parse(text) as T);
    } catch {
      return otherwise;
    }
  },
  write(key: string, value: unknown): void {
    try {
      if (value === null) sessionStorage.removeItem(PREFIX + key);
      else sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Losing a draft on reload is all that can happen.
    }
  },
};
