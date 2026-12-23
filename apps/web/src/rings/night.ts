import { type RefObject, useContext, useLayoutEffect } from "react";

import { StageContext } from "./stage-context.tsx";
import type { Stage } from "./stage.ts";

/** How many screens want the darker background right now. Two overlap while one replaces another. */
let wanted = 0;

/**
 * Darkens the page for as long as this screen shows sealed answers. The night spreads from `from`,
 * the ring that was just sealed, and is swallowed by the ring of whichever screen comes next.
 */
export function useNight(from: RefObject<Element | null>): void {
  const stage = useContext(StageContext);
  useLayoutEffect(() => {
    wanted += 1;
    queueMicrotask(() => settle(stage, from.current));
    return () => {
      wanted -= 1;
      // By then the next screen is on the page, and its ring can be found.
      queueMicrotask(() => settle(stage, document.querySelector(".scene .ring")));
    };
  }, [from, stage]);
}

function settle(stage: Stage | null, from: Element | null): void {
  const on = wanted > 0;
  // It may have been told before the stage was ready.
  stage?.night(on);
  const root = document.documentElement;
  const night = document.getElementById("night");
  if (!night || root.classList.contains("dark") === on) return;
  const box = from?.getBoundingClientRect();
  const x = box ? box.left + box.width / 2 : innerWidth / 2;
  const y = box ? box.top + box.height / 2 : innerHeight / 2;
  const circle = (radius: string) => `circle(${radius} at ${x}px ${y}px)`;
  night.style.transition = "none";
  night.style.clipPath = circle(on ? "0px" : "150vmax");
  // Asking for its size makes the browser take the starting point before it animates.
  night.getBoundingClientRect();
  night.style.transition = "";
  night.style.clipPath = circle(on ? "150vmax" : "0px");
  root.classList.toggle("dark", on);
}
