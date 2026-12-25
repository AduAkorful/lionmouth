import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

/** Something to tell someone about what they just did. */
export interface Said {
  text: string;
  /** Counts up, so that the same words are read out again after another try. */
  time: number;
}

/** What went wrong last, and a way to say it. `null` takes it back. */
export function useHint(): [said: Said | null, say: (text: string | null) => void] {
  const [said, setSaid] = useState<Said | null>(null);
  const say = useCallback(
    (text: string | null) =>
      setSaid((before) => (text === null ? null : { text, time: (before?.time ?? 0) + 1 })),
    [],
  );
  return [said, say];
}

interface HintProps {
  children?: Said | string | null | undefined;
  /** What is happening meanwhile, for example while something is being sent. */
  busy?: ReactNode;
  /** For the field it is about. */
  id?: string;
}

/** Says what went wrong. It comes into view by itself, since the button may be at the very bottom. */
export function Hint({ children, busy, id }: HintProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const said = typeof children === "string" ? { text: children, time: 0 } : (children ?? null);
  const text = said?.text;
  const time = said?.time;
  useEffect(() => {
    if (text) ref.current?.scrollIntoView({ block: "nearest" });
  }, [text, time]);
  return (
    <p className={busy ? "hint busy" : "hint"} role="status" ref={ref} id={id}>
      <span key={busy ? "busy" : time}>{busy || text}</span>
    </p>
  );
}
