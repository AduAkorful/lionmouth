import { vi } from "vitest";

/** Storage as a browser gives it to a page. Hand the same one to a new page to reload it. */
export function storage(kept: Record<string, string> = {}): Storage {
  const items = new Map(Object.entries(kept));
  return {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
  };
}

/** What storage does when someone has blocked it. */
export function blockedStorage(): Storage {
  const refuse = () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };
  return { ...storage(), getItem: refuse, setItem: refuse, removeItem: refuse };
}

/** Opens the wallet module as a new page would, with nothing left over from the last one. */
export async function openPage(
  { local = storage(), session = storage() } = {},
  page: Record<string, unknown> = {},
) {
  vi.resetModules();
  const window = Object.assign(new EventTarget(), page);
  vi.stubGlobal("window", window);
  vi.stubGlobal("localStorage", local);
  vi.stubGlobal("sessionStorage", session);
  return { ...(await import("../../src/wallet/index.ts")), window, local, session };
}
