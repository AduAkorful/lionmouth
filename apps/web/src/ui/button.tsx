import type { ComponentProps } from "react";

interface ButtonProps extends ComponentProps<"button"> {
  /** It is at work, and shows that. Until it is done, it does nothing. */
  busy?: boolean | undefined;
  /** It does nothing for now, because something else is at work or missing. */
  waiting?: boolean | undefined;
}

/**
 * A button that stays where the keyboard is while it does nothing. A disabled one would lose the focus,
 * and whoever can't see the page would have to find their place again.
 */
export function Button(props: ButtonProps) {
  const { busy = false, waiting = false, type = "button", onClick, ...rest } = props;
  const idle = busy || waiting;
  return (
    <button
      {...rest}
      type={type}
      aria-disabled={idle || undefined}
      data-busy={busy || undefined}
      onClick={(event) => {
        // For a form's own button, this also stops the form, even if Enter was pressed in a field.
        if (idle) event.preventDefault();
        else onClick?.(event);
      }}
    />
  );
}
