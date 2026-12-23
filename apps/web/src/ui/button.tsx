import type { ComponentProps } from "react";

interface ButtonProps extends ComponentProps<"button"> {
  /** It is at work, or something else is, so it does nothing for now. */
  busy?: boolean | undefined;
}

/**
 * A button that stays where the keyboard is while it is busy. A disabled one would lose the focus,
 * and whoever can't see the page would have to find their place again.
 */
export function Button({ busy = false, type = "button", onClick, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        // For a form's own button, this also stops the form, even if Enter was pressed in a field.
        if (busy) event.preventDefault();
        else onClick?.(event);
      }}
    />
  );
}
