import { type RefObject, useEffect, useRef } from "react";

/** The browser has just loaded the page and starts at the top by itself. */
let justLoaded = true;

/**
 * Names the browser tab, starts at the top, and moves the focus to the new heading, so someone who
 * can't see the page hears that it changed. `key` changes when the same screen shows another thing.
 */
export function usePage(title: string, key: unknown = title): RefObject<HTMLHeadingElement | null> {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = title ? `${title} | Lionmouth` : "Lionmouth";
  }, [title]);
  useEffect(() => {
    if (justLoaded) {
      // A moment later, because React runs this twice while the app is being worked on.
      setTimeout(() => (justLoaded = false));
      return;
    }
    scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [key]);
  return heading;
}
