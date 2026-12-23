import { useEffect, useState } from "react";

import { countdown, now } from "../data/time.ts";

/** The time, again every second. */
export function useNow(): number {
  const [time, setTime] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setTime(now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return time;
}

/** Digits in boxes of the same width, so the line doesn't shake as they change. */
export function Digits({ text }: { text: string }) {
  return (
    <span className="digits">
      {/* Read out as one time, not digit by digit. */}
      <span className="hidden">{text}</span>
      <span aria-hidden="true">
        {Array.from(text, (letter, i) => (/\d/.test(letter) ? <i key={i}>{letter}</i> : letter))}
      </span>
    </span>
  );
}

export function Countdown({ until }: { until: number }) {
  const { days, clock } = countdown(until - useNow());
  return (
    <>
      {days > 0 && `${days} ${days === 1 ? "day" : "days"} `}
      <Digits text={clock} />
    </>
  );
}
