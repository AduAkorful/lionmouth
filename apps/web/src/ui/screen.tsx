import { type ComponentType, use } from "react";

/** A screen whose code is fetched on its own. */
export interface Screen<Props> {
  (props: Props): React.ReactNode;
  /** Fetches the code ahead of time, so the screen is there at once when it is opened. */
  fetch: () => Promise<unknown>;
}

/**
 * Like React's `lazy`, but a screen that is here already is drawn at once. `lazy` shows an empty page
 * first, even then, and leaves it there for a moment.
 */
export function screen<Props extends object>(
  open: () => Promise<ComponentType<Props>>,
): Screen<Props> {
  let here: ComponentType<Props> | null = null;
  let coming: Promise<ComponentType<Props>> | null = null;
  let failed = false;

  const fetch = () => {
    if (coming && !failed) return coming;
    failed = false;
    coming = open();
    coming.then(
      (Found) => (here = Found),
      () => (failed = true),
    );
    return coming;
  };
  // Drawing never tries again by itself, or a page without a connection would do so forever.
  const Shown = (props: Props) => {
    const Found = here ?? use(coming ?? fetch());
    return <Found {...props} />;
  };
  return Object.assign(Shown, { fetch });
}
