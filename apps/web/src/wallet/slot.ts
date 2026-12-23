/** One thing this browser remembers, as text. */
export interface Slot {
  read(): string | null;
  write(text: string | null): void;
}

/**
 * Storage can be blocked, full or missing. Then the text is only kept until the page is closed, so
 * a wallet still works for as long as someone is looking at it.
 */
export function slot(area: "localStorage" | "sessionStorage", key: string): Slot {
  let unsaved: string | null | undefined;
  return {
    read() {
      if (unsaved !== undefined) return unsaved;
      try {
        return globalThis[area].getItem(key);
      } catch {
        return null;
      }
    },
    write(text) {
      try {
        if (text === null) globalThis[area].removeItem(key);
        else globalThis[area].setItem(key, text);
        unsaved = undefined;
      } catch {
        unsaved = text;
      }
    },
  };
}
