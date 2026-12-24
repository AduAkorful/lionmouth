import { type ReactNode, useEffect, useId, useRef } from "react";

interface DialogProps {
  title: string;
  /** Null while it can't be closed, because something is under way. */
  onClose: (() => void) | null;
  className?: string;
  /** Comes before the title. */
  above?: ReactNode;
  children: ReactNode;
}

/** A window over the page. Escape, and a click outside it, close it. */
export function Dialog({ title, onClose, className, above, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement;
    dialog.showModal();
    // Not the first button, or a held Enter key would press it before anything is read.
    dialog.focus();
    return () => {
      dialog.close();
      // By now something else may have the focus, such as the heading of a new screen.
      if (document.activeElement && document.activeElement !== document.body) return;
      const usable = before instanceof HTMLElement && before.isConnected && before.tabIndex >= 0;
      const next = usable ? before : document.querySelector<HTMLElement>("h1");
      next?.focus({ preventScroll: true });
    };
  }, []);
  // The button that led to a new title may be gone by now, and the focus with it.
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.contains(document.activeElement)) dialog.focus();
  }, [title]);
  return (
    <dialog
      ref={ref}
      className={className}
      tabIndex={-1}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose?.();
      }}
    >
      <div className="stack">
        {above}
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
