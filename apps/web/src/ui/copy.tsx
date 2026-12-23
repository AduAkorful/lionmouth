import { useEffect, useState } from "react";

/** Copies a text, and says so for a moment. `of` tells it from others that say the same. */
export function CopyButton({
  text,
  of,
  children = "Copy",
  className = "link",
}: {
  text: string;
  of?: string;
  children?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <button type="button" className={className} onClick={() => void copy()} aria-live="polite">
      {copied === null ? children : copied ? "Copied" : "Copying is blocked here"}
      {of && copied === null && <span className="hidden"> of {of}</span>}
    </button>
  );
}
