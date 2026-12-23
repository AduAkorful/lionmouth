import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { whenIdle } from "../data/idle.ts";
import { type Part, Stage } from "./stage.ts";

export const StageContext = createContext<Stage | null>(null);

/** Puts the canvas and the darker background for sealed answers behind the whole app. */
export function StageProvider({ children }: { children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  useEffect(() => {
    let made: Stage | null = null;
    // Getting the graphics card ready takes a moment, and the page can be read and used meanwhile.
    const stop = whenIdle(() => {
      try {
        made = new Stage(canvas.current!);
        setStage(made);
      } catch {
        // Everything a ring shows is also said in words, so the app works without them.
      }
    });
    return () => {
      stop();
      made?.close();
    };
  }, []);
  return (
    <StageContext value={stage}>
      <div id="night" />
      <div id="stage" aria-hidden="true">
        <canvas ref={canvas} />
      </div>
      {children}
    </StageContext>
  );
}

/** Keeps these parts in the gap that `ref` points at, for as long as it is on the page. */
export function useRing(ref: RefObject<Element | null>, parts: readonly Part[]): void {
  const stage = useContext(StageContext);
  // Compared by content, because screens make a new list each time they are drawn.
  const said = JSON.stringify(parts);
  useLayoutEffect(() => {
    if (ref.current) stage?.place(ref.current, JSON.parse(said) as Part[]);
  }, [stage, ref, said]);
  useLayoutEffect(() => {
    const gap = ref.current;
    return () => {
      if (gap) stage?.clear(gap);
    };
  }, [stage, ref]);
}
